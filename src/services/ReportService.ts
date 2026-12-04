import fs from 'fs';
import path from 'path';
import { Types } from 'mongoose';
import PDFDocument from 'pdfkit';
import * as XLSX from 'xlsx';
import { z } from 'zod';
import { OrgRole } from '../constants/roles';
import { NotFoundError, ValidationError } from '../errors/AppError';
import { DonorModel, DonorStatus } from '../models/Donor.model';
import { MonthlyDueModel } from '../models/MonthlyDue.model';
import { OrganizationModel } from '../models/Organization.model';
import { PaymentModel, PaymentStatus } from '../models/Payment.model';
import { PaymentReversalModel } from '../models/PaymentReversal.model';
import { SettlementModel } from '../models/Settlement.model';
import { WaiverModel } from '../models/Waiver.model';
import { toDhakaParts } from '../utils/bdCalendar';
import { paisaToBdtString } from '../utils/money';
import { sanitizeSpreadsheetRow } from '../utils/spreadsheet';
import { reportQuerySchema } from '../validators/phase7.validator';

type ReportQuery = z.infer<typeof reportQuerySchema>;

const LOGO_PATH = path.resolve(__dirname, '../../assets/RKM_DTS_logo.jpeg');
const BENGALI_FONT_PATH = path.resolve(
  __dirname,
  '../../assets/fonts/NotoSansBengali.ttf'
);

function resolveDateRange(query: ReportQuery): {
  start: Date;
  end: Date;
  label: string;
} {
  const now = new Date();
  const dhaka = toDhakaParts(now);

  if (query.periodType === 'DAILY') {
    const start = new Date(
      Date.UTC(dhaka.year, dhaka.month - 1, dhaka.day, 0, 0, 0) - 6 * 3600_000
    );
    const end = new Date(start.getTime() + 24 * 3600_000 - 1);
    return { start, end, label: `Daily (${dhaka.monthKey}-${String(dhaka.day).padStart(2, '0')})` };
  }
  if (query.periodType === 'MONTHLY') {
    const start = new Date(
      Date.UTC(dhaka.year, dhaka.month - 1, 1, 0, 0, 0) - 6 * 3600_000
    );
    const nextMonth = new Date(
      Date.UTC(dhaka.year, dhaka.month, 1, 0, 0, 0) - 6 * 3600_000 - 1
    );
    return { start, end: nextMonth, label: `Monthly (${dhaka.monthKey})` };
  }
  if (query.periodType === 'CALENDAR_YEAR') {
    const start = new Date(Date.UTC(dhaka.year, 0, 1, 0, 0, 0) - 6 * 3600_000);
    const end = new Date(Date.UTC(dhaka.year + 1, 0, 1, 0, 0, 0) - 6 * 3600_000 - 1);
    return { start, end, label: `Calendar Year (${dhaka.year})` };
  }
  if (query.periodType === 'FISCAL_YEAR_BD') {
    const fyStartYear = dhaka.month >= 7 ? dhaka.year : dhaka.year - 1;
    const start = new Date(Date.UTC(fyStartYear, 6, 1, 0, 0, 0) - 6 * 3600_000);
    const end = new Date(Date.UTC(fyStartYear + 1, 6, 1, 0, 0, 0) - 6 * 3600_000 - 1);
    return { start, end, label: `BD Fiscal Year (${fyStartYear}-${fyStartYear + 1})` };
  }

  const start = query.startDate ?? new Date(Date.UTC(dhaka.year, 0, 1));
  const end = query.endDate ?? now;
  if (start > end) {
    throw new ValidationError('startDate must be before or equal to endDate');
  }
  return {
    start,
    end,
    label: `Custom (${start.toISOString().slice(0, 10)} to ${end.toISOString().slice(0, 10)})`,
  };
}

export class ReportService {
  static async generateReportData(
    orgId: Types.ObjectId,
    query: ReportQuery,
    actorUid: string,
    actorRole: string
  ) {
    const org = await OrganizationModel.findById(orgId).lean().exec();
    if (!org) throw new NotFoundError('Organization not found');

    const { start, end, label } = resolveDateRange(query);
    const isModerator = actorRole === OrgRole.MODERATOR;

    let rows: Array<Record<string, unknown>> = [];
    let totalAmountPaisa = 0;

    if (query.reportType === 'COLLECTIONS' || query.reportType === 'SUMMARY') {
      const payments = await PaymentModel.find({
        orgId,
        status: PaymentStatus.FINALIZED,
        ...(isModerator ? { collectorId: new Types.ObjectId(actorUid) } : {}),
        transactionDate: { $gte: start, $lte: end },
      })
        .populate('donorId', 'donorCode name')
        .populate('collectorId', 'name')
        .sort({ transactionDate: -1 })
        .limit(500)
        .lean()
        .exec();

      rows = payments.map((p) => {
        totalAmountPaisa += p.amountPaisa;
        const donor = p.donorId as unknown as { donorCode?: string; name?: string } | null;
        const collector = p.collectorId as unknown as { name?: string } | null;
        return {
          date: new Date(p.transactionDate).toISOString().slice(0, 10),
          type: p.donationType,
          donor: donor?.name ?? p.walkInDonorName ?? 'Anonymous',
          donorCode: donor?.donorCode ?? '',
          method: p.paymentMethod,
          isCash: p.isCash ? 'Yes' : 'No',
          amountBdt: paisaToBdtString(p.amountPaisa),
          collector: collector?.name ?? '',
        };
      });
    } else if (
      query.reportType === 'OUTSTANDING_DUES' ||
      query.reportType === 'OVERDUE_DUES'
    ) {
      const now = new Date();
      const dues = await MonthlyDueModel.find({
        orgId,
        remainingBalancePaisa: { $gt: 0 },
        ...(query.reportType === 'OVERDUE_DUES'
          ? { overdueStartsAt: { $lte: now } }
          : {}),
      })
        .sort({ monthKey: 1 })
        .limit(500)
        .lean()
        .exec();

      rows = dues.map((d) => {
        totalAmountPaisa += d.remainingBalancePaisa;
        return {
          monthKey: d.monthKey,
          donor: d.donorSnapshot?.name ?? '',
          donorCode: d.donorSnapshot?.donorCode ?? '',
          status: d.status,
          originalBdt: paisaToBdtString(d.originalAmountPaisa),
          remainingBdt: paisaToBdtString(d.remainingBalancePaisa),
        };
      });
    } else if (query.reportType === 'WAIVERS') {
      const waivers = await WaiverModel.find({
        orgId,
        approvedAt: { $gte: start, $lte: end },
      })
        .populate('donorId', 'donorCode name')
        .sort({ approvedAt: -1 })
        .limit(500)
        .lean()
        .exec();

      rows = waivers.map((w) => {
        totalAmountPaisa += w.waivedAmountPaisa;
        const donor = w.donorId as unknown as { donorCode?: string; name?: string } | null;
        return {
          monthKey: w.monthKey,
          donor: donor?.name ?? '',
          waivedBdt: paisaToBdtString(w.waivedAmountPaisa),
          reason: w.reason,
        };
      });
    } else if (query.reportType === 'REVERSALS') {
      const reversals = await PaymentReversalModel.find({
        orgId,
        reversedAt: { $gte: start, $lte: end },
      })
        .populate('donorId', 'donorCode name')
        .sort({ reversedAt: -1 })
        .limit(500)
        .lean()
        .exec();

      rows = reversals.map((r) => {
        totalAmountPaisa += r.reversedAmountPaisa;
        const donor = r.donorId as unknown as { donorCode?: string; name?: string } | null;
        return {
          date: new Date(r.reversedAt).toISOString().slice(0, 10),
          type: r.donationType,
          donor: donor?.name ?? '',
          reversedBdt: paisaToBdtString(r.reversedAmountPaisa),
          reason: r.reason,
        };
      });
    } else if (query.reportType === 'SETTLEMENTS') {
      const settlements = await SettlementModel.find({
        orgId,
        ...(isModerator ? { collectorId: new Types.ObjectId(actorUid) } : {}),
        submittedAt: { $gte: start, $lte: end },
      })
        .populate('collectorId', 'name')
        .sort({ submittedAt: -1 })
        .limit(500)
        .lean()
        .exec();

      rows = settlements.map((s) => {
        totalAmountPaisa += s.handedOverAmountPaisa;
        const collector = s.collectorId as unknown as { name?: string } | null;
        return {
          code: s.settlementCode,
          collector: collector?.name ?? '',
          status: s.status,
          recordedBdt: paisaToBdtString(s.recordedTotalPaisa),
          handedOverBdt: paisaToBdtString(s.handedOverAmountPaisa),
          discrepancyBdt: paisaToBdtString(s.discrepancyPaisa),
        };
      });
    } else if (query.reportType === 'COLLECTOR_PERFORMANCE') {
      const agg = await PaymentModel.aggregate([
        {
          $match: {
            orgId,
            status: PaymentStatus.FINALIZED,
            ...(isModerator
              ? { collectorId: new Types.ObjectId(actorUid) }
              : {}),
            transactionDate: { $gte: start, $lte: end },
          },
        },
        {
          $group: {
            _id: '$collectorId',
            totalPaisa: { $sum: '$amountPaisa' },
            cashPaisa: { $sum: { $cond: ['$isCash', '$amountPaisa', 0] } },
            count: { $sum: 1 },
          },
        },
      ]).exec();

      rows = agg.map((item) => {
        totalAmountPaisa += item.totalPaisa as number;
        return {
          collectorId: String(item._id),
          paymentsCount: item.count,
          totalBdt: paisaToBdtString(item.totalPaisa as number),
          cashBdt: paisaToBdtString(item.cashPaisa as number),
        };
      });
    } else if (query.reportType === 'DONOR_CREDITS') {
      const donors = await DonorModel.find({
        orgId,
        status: DonorStatus.ACTIVE,
        creditBalancePaisa: { $gt: 0 },
      })
        .sort({ creditBalancePaisa: -1 })
        .limit(500)
        .lean()
        .exec();

      rows = donors.map((d) => {
        totalAmountPaisa += d.creditBalancePaisa;
        return {
          donorCode: d.donorCode,
          name: d.name,
          creditBalanceBdt: paisaToBdtString(d.creditBalancePaisa),
        };
      });
    }

    return {
      organization: {
        organizationCode: org.organizationCode,
        nameBn: org.nameBn,
        nameEn: org.nameEn,
      },
      reportType: query.reportType,
      periodLabel: label,
      generatedAt: new Date(),
      rowCount: rows.length,
      totalAmountPaisa,
      totalAmountBdt: paisaToBdtString(totalAmountPaisa),
      rows,
    };
  }

  static async exportReportBuffer(
    orgId: Types.ObjectId,
    query: ReportQuery,
    format: 'csv' | 'xlsx' | 'pdf',
    lang: 'bn' | 'en',
    actorUid: string,
    actorRole: string
  ): Promise<{ buffer: Buffer; contentType: string; filename: string }> {
    const report = await this.generateReportData(
      orgId,
      query,
      actorUid,
      actorRole
    );
    const baseName = `rkm-dts-${query.reportType.toLowerCase()}`;

    if (format === 'csv' || format === 'xlsx') {
      const safeRows = report.rows.map(sanitizeSpreadsheetRow);
      const ws = XLSX.utils.json_to_sheet(
        safeRows.length > 0 ? safeRows : [{ message: 'No data' }]
      );
      if (format === 'csv') {
        const csv = XLSX.utils.sheet_to_csv(ws);
        return {
          buffer: Buffer.from(csv, 'utf-8'),
          contentType: 'text/csv; charset=utf-8',
          filename: `${baseName}.csv`,
        };
      }
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, query.reportType.slice(0, 31));
      const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
      return {
        buffer: xlsxBuf,
        contentType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        filename: `${baseName}.xlsx`,
      };
    }

    // Dynamic in-memory PDF with NotoSansBengali & official RKM logo
    const pdfBuffer = await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 36 });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      if (fs.existsSync(BENGALI_FONT_PATH)) {
        doc.registerFont('NotoBengali', BENGALI_FONT_PATH);
        doc.font('NotoBengali');
      }

      if (fs.existsSync(LOGO_PATH)) {
        doc.image(LOGO_PATH, 36, 28, { fit: [42, 42] });
      }

      const isBn = lang === 'bn';
      doc
        .fillColor('#0F3D6B')
        .fontSize(14)
        .text(
          isBn ? report.organization.nameBn : report.organization.nameEn,
          90,
          34
        );
      doc
        .fillColor('#52606D')
        .fontSize(10)
        .text(`${report.reportType} • ${report.periodLabel}`, 90, 54);
      doc.moveDown(2);

      doc
        .fillColor('#1A2530')
        .fontSize(11)
        .text(
          `${isBn ? 'মোট পরিমাণ' : 'Total Amount'}: BDT ${report.totalAmountBdt} (${report.rowCount} ${isBn ? 'টি রেকর্ড' : 'records'})`,
          36
        );
      doc.moveDown(0.8);

      doc.fontSize(9);
      for (const row of report.rows.slice(0, 100)) {
        doc.text(
          Object.entries(row)
            .map(([k, v]) => `${k}: ${String(v ?? '')}`)
            .join(' | '),
          { width: 520 }
        );
        doc.moveDown(0.25);
      }

      doc.end();
    });

    return {
      buffer: pdfBuffer,
      contentType: 'application/pdf',
      filename: `${baseName}.pdf`,
    };
  }
}
