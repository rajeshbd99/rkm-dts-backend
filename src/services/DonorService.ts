import { FilterQuery, Types } from 'mongoose';
import * as XLSX from 'xlsx';
import { z } from 'zod';
import { ConflictError, NotFoundError, ValidationError } from '../errors/AppError';
import { nextOrgSequence } from '../models/Counter.model';
import { DonorModel, DonorStatus, IDonor } from '../models/Donor.model';
import { normalizeBdPhone, tryNormalizeBdPhone } from '../utils/phone';
import {
  commitDonorImportSchema,
  createDonorSchema,
  listDonorsQuerySchema,
  mergeDonorsSchema,
  updateDonorSchema,
} from '../validators/donor.validator';
import { AssignmentService } from './AssignmentService';
import { AuditLogService } from './AuditLogService';

type CreateDonorInput = z.infer<typeof createDonorSchema>;
type UpdateDonorInput = z.infer<typeof updateDonorSchema>;
type ListDonorsQuery = z.infer<typeof listDonorsQuerySchema>;
type MergeDonorsInput = z.infer<typeof mergeDonorsSchema>;
type CommitImportInput = z.infer<typeof commitDonorImportSchema>;

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface DuplicateCandidate {
  id: string;
  donorCode: string;
  name: string;
  phone?: string;
  address?: string;
  matchReason: string;
}

export class DonorService {
  static async findDuplicates(
    orgId: Types.ObjectId,
    input: { name?: string; phone?: string | null; address?: string | null },
    excludeDonorId?: Types.ObjectId
  ): Promise<DuplicateCandidate[]> {
    const orClauses: FilterQuery<IDonor>[] = [];
    const normalizedPhone = tryNormalizeBdPhone(input.phone);

    if (normalizedPhone) {
      orClauses.push({ normalizedPhone: normalizedPhone.e164 });
    }

    if (input.name && input.name.trim().length >= 2) {
      const normName = input.name.trim().toLowerCase();
      if (input.address && input.address.trim().length >= 3) {
        orClauses.push({
          normalizedName: normName,
          address: new RegExp(`^${escapeRegex(input.address.trim())}$`, 'i'),
        });
      } else if (!normalizedPhone) {
        orClauses.push({ normalizedName: normName });
      }
    }

    if (orClauses.length === 0) return [];

    const query: FilterQuery<IDonor> = {
      orgId,
      status: { $ne: DonorStatus.MERGED },
      $or: orClauses,
    };
    if (excludeDonorId) {
      query._id = { $ne: excludeDonorId };
    }

    const matches = await DonorModel.find(query)
      .select('donorCode name phone normalizedPhone address')
      .limit(10)
      .lean()
      .exec();

    return matches.map((m) => ({
      id: m._id.toString(),
      donorCode: m.donorCode,
      name: m.name,
      phone: m.phone,
      address: m.address,
      matchReason:
        normalizedPhone && m.normalizedPhone === normalizedPhone.e164
          ? 'MATCHING_PHONE'
          : 'MATCHING_NAME_ADDRESS',
    }));
  }

  private static async generateDonorCode(orgId: Types.ObjectId): Promise<string> {
    const seq = await nextOrgSequence(orgId, 'DONOR');
    return `DNR-${String(seq).padStart(5, '0')}`;
  }

  static async createDonor(
    orgId: Types.ObjectId,
    input: CreateDonorInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    const normPhone = tryNormalizeBdPhone(input.phone);
    const normAltPhone = tryNormalizeBdPhone(input.alternatePhone);

    const duplicates = await this.findDuplicates(orgId, {
      name: input.name,
      phone: normPhone?.e164,
      address: input.address,
    });

    if (duplicates.length > 0 && !input.confirmDuplicate) {
      throw new ConflictError(
        'Potential duplicate donor(s) detected. Review and confirm to proceed.',
        'DUPLICATE_WARNING'
      );
    }

    const donorCode = await this.generateDonorCode(orgId);
    const donor = await DonorModel.create({
      orgId,
      donorCode,
      name: input.name.trim(),
      normalizedName: input.name.trim().toLowerCase(),
      phone: normPhone?.local,
      normalizedPhone: normPhone?.e164,
      alternatePhone: normAltPhone?.local,
      normalizedAlternatePhone: normAltPhone?.e164,
      email: input.email ? input.email.trim().toLowerCase() : undefined,
      profession: input.profession ?? undefined,
      address: input.address ?? undefined,
      area: input.area ?? undefined,
      upazila: input.upazila ?? undefined,
      district: input.district ?? undefined,
      division: input.division ?? undefined,
      notes: input.notes ?? undefined,
      communicationConsent: input.communicationConsent,
      assignedCollectorId:
        input.assignedCollectorId && Types.ObjectId.isValid(input.assignedCollectorId)
          ? new Types.ObjectId(input.assignedCollectorId)
          : null,
      status: DonorStatus.ACTIVE,
      createdBy: new Types.ObjectId(actorUid),
    });

    await AuditLogService.record({
      orgId,
      actorUid,
      actorRole,
      action: 'DONOR_CREATED',
      entityType: 'Donor',
      entityId: donor._id.toString(),
      correlationId,
      afterSnapshot: {
        donorCode: donor.donorCode,
        name: donor.name,
        normalizedPhone: donor.normalizedPhone,
      },
    });

    return { donor, duplicateWarnings: duplicates };
  }

  static async listDonors(
    orgId: Types.ObjectId,
    query: ListDonorsQuery,
    actorUid?: string,
    actorRole?: string
  ) {
    const filter: FilterQuery<IDonor> = {
      orgId,
      status: query.status ?? { $ne: DonorStatus.MERGED },
    };

    if (actorUid && actorRole) {
      const allowedIds = await AssignmentService.getAllowedDonorIds(
        orgId,
        actorUid,
        actorRole
      );
      if (allowedIds !== null) {
        filter._id = { $in: allowedIds };
      }
    }

    if (query.area) {
      filter.area = new RegExp(`^${escapeRegex(query.area)}`, 'i');
    }
    if (query.district) {
      filter.district = new RegExp(`^${escapeRegex(query.district)}`, 'i');
    }
    if (query.assignedCollectorId && Types.ObjectId.isValid(query.assignedCollectorId)) {
      filter.assignedCollectorId = new Types.ObjectId(query.assignedCollectorId);
    }

    if (query.search && query.search.trim().length > 0) {
      const term = query.search.trim();
      const escaped = escapeRegex(term);
      const searchOr: FilterQuery<IDonor>[] = [
        { donorCode: new RegExp(`^${escaped}`, 'i') },
        { normalizedName: new RegExp(escaped.toLowerCase(), 'i') },
        { area: new RegExp(`^${escaped}`, 'i') },
        { district: new RegExp(`^${escaped}`, 'i') },
      ];

      // Support searching by partial or full BD phone
      const digitsOnly = term.replace(/[^\d+]/g, '');
      if (digitsOnly.length >= 4) {
        searchOr.push({ normalizedPhone: new RegExp(escapeRegex(digitsOnly)) });
        searchOr.push({ phone: new RegExp(escapeRegex(digitsOnly)) });
      }

      filter.$or = searchOr;
    }

    const sortDir = query.sortOrder === 'asc' ? 1 : -1;
    const sortMap: Record<string, Record<string, 1 | -1>> = {
      createdAt: { createdAt: sortDir },
      name: { normalizedName: sortDir },
      donorCode: { donorCode: sortDir },
    };

    const skip = (query.page - 1) * query.limit;

    const [items, total] = await Promise.all([
      DonorModel.find(filter)
        .sort(sortMap[query.sortBy] ?? { createdAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean()
        .exec(),
      DonorModel.countDocuments(filter).exec(),
    ]);

    return {
      items,
      pagination: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  static async getDonorById(
    orgId: Types.ObjectId,
    donorId: string,
    actorUid?: string,
    actorRole?: string
  ) {
    if (!Types.ObjectId.isValid(donorId)) {
      throw new ValidationError('Invalid donor ID');
    }
    const donor = await DonorModel.findOne({
      _id: new Types.ObjectId(donorId),
      orgId,
    })
      .lean()
      .exec();

    if (!donor) {
      throw new NotFoundError('Donor not found');
    }
    if (actorUid && actorRole) {
      await AssignmentService.assertModeratorDonorAccess(
        orgId,
        actorUid,
        actorRole,
        donor
      );
    }
    return donor;
  }

  static async updateDonor(
    orgId: Types.ObjectId,
    donorId: string,
    input: UpdateDonorInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(donorId)) {
      throw new ValidationError('Invalid donor ID');
    }

    const donor = await DonorModel.findOne({
      _id: new Types.ObjectId(donorId),
      orgId,
    }).exec();

    if (!donor) {
      throw new NotFoundError('Donor not found');
    }
    if (donor.status === DonorStatus.MERGED) {
      throw new ConflictError('Cannot edit a merged donor profile', 'DONOR_MERGED');
    }

    const beforeSnapshot = {
      name: donor.name,
      phone: donor.phone,
      status: donor.status,
      address: donor.address,
    };

    if (input.name !== undefined) {
      donor.name = input.name.trim();
      donor.normalizedName = input.name.trim().toLowerCase();
    }
    if (input.phone !== undefined) {
      const norm = tryNormalizeBdPhone(input.phone);
      donor.phone = norm?.local;
      donor.normalizedPhone = norm?.e164;
    }
    if (input.alternatePhone !== undefined) {
      const normAlt = tryNormalizeBdPhone(input.alternatePhone);
      donor.alternatePhone = normAlt?.local;
      donor.normalizedAlternatePhone = normAlt?.e164;
    }
    if (input.email !== undefined) {
      donor.email = input.email ? input.email.trim().toLowerCase() : undefined;
    }
    if (input.profession !== undefined) donor.profession = input.profession ?? undefined;
    if (input.address !== undefined) donor.address = input.address ?? undefined;
    if (input.area !== undefined) donor.area = input.area ?? undefined;
    if (input.upazila !== undefined) donor.upazila = input.upazila ?? undefined;
    if (input.district !== undefined) donor.district = input.district ?? undefined;
    if (input.division !== undefined) donor.division = input.division ?? undefined;
    if (input.notes !== undefined) donor.notes = input.notes ?? undefined;
    if (input.communicationConsent !== undefined) {
      donor.communicationConsent = input.communicationConsent;
    }
    if (input.status !== undefined) {
      donor.status = input.status;
    }
    if (input.assignedCollectorId !== undefined) {
      donor.assignedCollectorId =
        input.assignedCollectorId && Types.ObjectId.isValid(input.assignedCollectorId)
          ? new Types.ObjectId(input.assignedCollectorId)
          : null;
    }

    donor.updatedBy = new Types.ObjectId(actorUid);
    await donor.save();

    await AuditLogService.record({
      orgId,
      actorUid,
      actorRole,
      action: 'DONOR_UPDATED',
      entityType: 'Donor',
      entityId: donor._id.toString(),
      correlationId,
      beforeSnapshot,
      afterSnapshot: {
        name: donor.name,
        phone: donor.phone,
        status: donor.status,
        address: donor.address,
      },
    });

    return donor;
  }

  static async deactivateDonor(
    orgId: Types.ObjectId,
    donorId: string,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (!Types.ObjectId.isValid(donorId)) {
      throw new ValidationError('Invalid donor ID');
    }

    const donor = await DonorModel.findOne({
      _id: new Types.ObjectId(donorId),
      orgId,
    }).exec();

    if (!donor) {
      throw new NotFoundError('Donor not found');
    }

    if (donor.hasFinancialHistory) {
      throw new ConflictError(
        'Cannot delete donor with financial history; update status to INACTIVE instead',
        'DONOR_HAS_FINANCIAL_HISTORY'
      );
    }

    donor.status = DonorStatus.INACTIVE;
    donor.updatedBy = new Types.ObjectId(actorUid);
    await donor.save();

    await AuditLogService.record({
      orgId,
      actorUid,
      actorRole,
      action: 'DONOR_DEACTIVATED',
      entityType: 'Donor',
      entityId: donor._id.toString(),
      correlationId,
    });

    return donor;
  }

  static async mergeDonors(
    orgId: Types.ObjectId,
    input: MergeDonorsInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    if (
      !Types.ObjectId.isValid(input.sourceDonorId) ||
      !Types.ObjectId.isValid(input.targetDonorId)
    ) {
      throw new ValidationError('Invalid donor ID(s) for merge');
    }

    if (input.sourceDonorId === input.targetDonorId) {
      throw new ValidationError('Cannot merge a donor into itself');
    }

    const [source, target] = await Promise.all([
      DonorModel.findOne({
        _id: new Types.ObjectId(input.sourceDonorId),
        orgId,
      }).exec(),
      DonorModel.findOne({
        _id: new Types.ObjectId(input.targetDonorId),
        orgId,
      }).exec(),
    ]);

    if (!source || !target) {
      throw new NotFoundError(
        'Both source and target donors must exist in the same organization'
      );
    }

    if (source.status === DonorStatus.MERGED || target.status === DonorStatus.MERGED) {
      throw new ConflictError('Cannot merge an already merged donor', 'DONOR_ALREADY_MERGED');
    }

    const beforeSnapshot = {
      sourceId: source._id.toString(),
      sourceCode: source.donorCode,
      sourceStatus: source.status,
      targetId: target._id.toString(),
      targetCode: target.donorCode,
    };

    if (source.hasFinancialHistory) {
      target.hasFinancialHistory = true;
      await target.save();
    }

    source.status = DonorStatus.MERGED;
    source.mergedIntoDonorId = target._id;
    source.mergedAt = new Date();
    source.mergedBy = new Types.ObjectId(actorUid);
    source.mergeReason = input.reason;
    source.updatedBy = new Types.ObjectId(actorUid);
    await source.save();

    await AuditLogService.record({
      orgId,
      actorUid,
      actorRole,
      action: 'DONOR_MERGED',
      entityType: 'Donor',
      entityId: target._id.toString(),
      reason: input.reason,
      correlationId,
      beforeSnapshot,
      afterSnapshot: {
        survivingDonorId: target._id.toString(),
        mergedDonorId: source._id.toString(),
      },
    });

    return {
      survivingDonor: target,
      mergedDonor: source,
    };
  }

  static async previewImport(orgId: Types.ObjectId, buffer: Buffer) {
    const workbook = XLSX.read(buffer, { type: 'buffer', raw: true });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new ValidationError('Uploaded file contains no sheets');
    }

    const sheet = workbook.Sheets[firstSheetName];
    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: '',
    });

    if (rawRows.length === 0) {
      throw new ValidationError('Uploaded file contains no data rows');
    }
    if (rawRows.length > 500) {
      throw new ValidationError('Maximum 500 rows allowed per import batch');
    }

    const firstRowKeys = Object.keys(rawRows[0]).map((k) => k.trim().toLowerCase());
    if (!firstRowKeys.includes('name')) {
      throw new ValidationError('Missing required header column: "name"');
    }

    const validRows: Array<Record<string, unknown>> = [];
    const invalidRows: Array<{ rowNumber: number; error: string; raw: Record<string, unknown> }> =
      [];

    for (let i = 0; i < rawRows.length; i++) {
      const rowNumber = i + 2; // 1-indexed + header row
      const normalizedObj: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(rawRows[i])) {
        normalizedObj[k.trim().toLowerCase()] = typeof v === 'string' ? v.trim() : v;
      }

      const name = String(normalizedObj.name ?? '').trim();
      if (name.length < 2) {
        invalidRows.push({
          rowNumber,
          error: 'Name is required (min 2 characters)',
          raw: rawRows[i],
        });
        continue;
      }

      const rawPhone = normalizedObj.phone ? String(normalizedObj.phone).trim() : '';
      let normPhone: { e164: string; local: string } | null = null;
      if (rawPhone.length > 0) {
        try {
          normPhone = normalizeBdPhone(rawPhone);
        } catch (err) {
          invalidRows.push({
            rowNumber,
            error: err instanceof Error ? err.message : 'Invalid phone',
            raw: rawRows[i],
          });
          continue;
        }
      }

      const duplicates = await this.findDuplicates(orgId, {
        name,
        phone: normPhone?.e164,
        address: normalizedObj.address ? String(normalizedObj.address) : undefined,
      });

      validRows.push({
        rowNumber,
        name,
        phone: normPhone?.local ?? null,
        normalizedPhone: normPhone?.e164 ?? null,
        alternatePhone: normalizedObj.alternatephone
          ? String(normalizedObj.alternatephone)
          : null,
        email: normalizedObj.email ? String(normalizedObj.email) : null,
        profession: normalizedObj.profession ? String(normalizedObj.profession) : null,
        address: normalizedObj.address ? String(normalizedObj.address) : null,
        area: normalizedObj.area ? String(normalizedObj.area) : null,
        upazila: normalizedObj.upazila ? String(normalizedObj.upazila) : null,
        district: normalizedObj.district ? String(normalizedObj.district) : null,
        division: normalizedObj.division ? String(normalizedObj.division) : null,
        communicationConsent:
          String(normalizedObj.communicationconsent ?? 'true').toLowerCase() !== 'false',
        duplicateWarnings: duplicates,
      });
    }

    return {
      summary: {
        totalRows: rawRows.length,
        validCount: validRows.length,
        invalidCount: invalidRows.length,
        duplicateWarningCount: validRows.filter(
          (r) => (r.duplicateWarnings as unknown[]).length > 0
        ).length,
      },
      validRows,
      invalidRows,
    };
  }

  static async commitImport(
    orgId: Types.ObjectId,
    input: CommitImportInput,
    actorUid: string,
    actorRole: string,
    correlationId?: string
  ) {
    const createdDonors: IDonor[] = [];

    for (const row of input.rows) {
      const normPhone = tryNormalizeBdPhone(row.phone);
      const normAltPhone = tryNormalizeBdPhone(row.alternatePhone);
      const donorCode = await this.generateDonorCode(orgId);

      const donor = await DonorModel.create({
        orgId,
        donorCode,
        name: row.name.trim(),
        normalizedName: row.name.trim().toLowerCase(),
        phone: normPhone?.local,
        normalizedPhone: normPhone?.e164,
        alternatePhone: normAltPhone?.local,
        normalizedAlternatePhone: normAltPhone?.e164,
        email: row.email ? row.email.trim().toLowerCase() : undefined,
        profession: row.profession ?? undefined,
        address: row.address ?? undefined,
        area: row.area ?? undefined,
        upazila: row.upazila ?? undefined,
        district: row.district ?? undefined,
        division: row.division ?? undefined,
        communicationConsent: row.communicationConsent,
        status: DonorStatus.ACTIVE,
        createdBy: new Types.ObjectId(actorUid),
      });
      createdDonors.push(donor);
    }

    await AuditLogService.record({
      orgId,
      actorUid,
      actorRole,
      action: 'DONOR_IMPORT_COMMITTED',
      entityType: 'Donor',
      entityId: orgId.toString(),
      correlationId,
      afterSnapshot: {
        importedCount: createdDonors.length,
      },
    });

    return {
      importedCount: createdDonors.length,
      donors: createdDonors,
    };
  }
}
