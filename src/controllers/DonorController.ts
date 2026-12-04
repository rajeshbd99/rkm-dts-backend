import { NextFunction, Request, Response } from 'express';
import { ValidationError } from '../errors/AppError';
import { DonorService } from '../services/DonorService';
import { sendSuccess } from '../utils/apiResponse';
import {
  commitDonorImportSchema,
  createDonorSchema,
  listDonorsQuerySchema,
  mergeDonorsSchema,
  updateDonorSchema,
} from '../validators/donor.validator';

export class DonorController {
  static async checkDuplicates(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const duplicates = await DonorService.findDuplicates(req.orgContext!.orgId, {
        name: req.body?.name as string | undefined,
        phone: req.body?.phone as string | undefined,
        address: req.body?.address as string | undefined,
      });
      sendSuccess(res, { duplicates }, 'Duplicate check completed');
    } catch (err) {
      next(err);
    }
  }

  static async create(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const parsed = createDonorSchema.parse(req.body);
      const result = await DonorService.createDonor(
        req.orgContext!.orgId,
        parsed,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      sendSuccess(res, result, 'Donor registered successfully', 201);
    } catch (err) {
      next(err);
    }
  }

  static async list(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const query = listDonorsQuerySchema.parse(req.query);
      const result = await DonorService.listDonors(
        req.orgContext!.orgId,
        query,
        req.authUser!.id,
        req.orgContext!.role
      );
      sendSuccess(res, result, 'Donors retrieved');
    } catch (err) {
      next(err);
    }
  }

  static async getById(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const donor = await DonorService.getDonorById(
        req.orgContext!.orgId,
        String(req.params.id),
        req.authUser!.id,
        req.orgContext!.role
      );
      sendSuccess(res, { donor }, 'Donor retrieved');
    } catch (err) {
      next(err);
    }
  }

  static async update(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const parsed = updateDonorSchema.parse(req.body);
      const donor = await DonorService.updateDonor(
        req.orgContext!.orgId,
        String(req.params.id),
        parsed,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      sendSuccess(res, { donor }, 'Donor updated successfully');
    } catch (err) {
      next(err);
    }
  }

  static async deactivate(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const donor = await DonorService.deactivateDonor(
        req.orgContext!.orgId,
        String(req.params.id),
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      sendSuccess(res, { donor }, 'Donor deactivated');
    } catch (err) {
      next(err);
    }
  }

  static async merge(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const parsed = mergeDonorsSchema.parse(req.body);
      const result = await DonorService.mergeDonors(
        req.orgContext!.orgId,
        parsed,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      sendSuccess(res, result, 'Donors merged successfully');
    } catch (err) {
      next(err);
    }
  }

  static async previewImport(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.file || !req.file.buffer) {
        throw new ValidationError('CSV or Excel file is required');
      }
      const preview = await DonorService.previewImport(
        req.orgContext!.orgId,
        req.file.buffer
      );
      sendSuccess(res, preview, 'Import preview generated');
    } catch (err) {
      next(err);
    }
  }

  static async commitImport(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const parsed = commitDonorImportSchema.parse(req.body);
      const result = await DonorService.commitImport(
        req.orgContext!.orgId,
        parsed,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      sendSuccess(res, result, 'Donors imported successfully', 201);
    } catch (err) {
      next(err);
    }
  }
}
