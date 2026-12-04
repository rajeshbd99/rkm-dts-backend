import { NextFunction, Request, Response } from 'express';
import { Types } from 'mongoose';
import { NotFoundError, ValidationError } from '../errors/AppError';
import { ReceiptModel } from '../models/Receipt.model';
import { AuditLogService } from '../services/AuditLogService';
import {
  ReceiptFormat,
  ReceiptLanguage,
  ReceiptPdfService,
} from '../services/ReceiptPdfService';
import { sendSuccess } from '../utils/apiResponse';

export class ReceiptController {
  static async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = String(req.params.id);
      if (!Types.ObjectId.isValid(id)) {
        throw new ValidationError('Invalid receipt ID');
      }
      const receipt = await ReceiptModel.findOne({
        _id: new Types.ObjectId(id),
        orgId: req.orgContext!.orgId,
      })
        .lean()
        .exec();

      if (!receipt) {
        throw new NotFoundError('Receipt not found');
      }
      sendSuccess(res, { receipt }, 'Receipt retrieved');
    } catch (err) {
      next(err);
    }
  }

  static async reprint(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = String(req.params.id);
      if (!Types.ObjectId.isValid(id)) {
        throw new ValidationError('Invalid receipt ID');
      }

      const receipt = await ReceiptModel.findOneAndUpdate(
        { _id: new Types.ObjectId(id), orgId: req.orgContext!.orgId },
        { $inc: { reprintCount: 1 }, $set: { lastReprintedAt: new Date() } },
        { new: true }
      ).exec();

      if (!receipt) {
        throw new NotFoundError('Receipt not found');
      }

      await AuditLogService.record({
        orgId: req.orgContext!.orgId,
        actorUid: req.authUser!.id,
        actorRole: req.orgContext!.role,
        action: 'RECEIPT_REPRINTED',
        entityType: 'Receipt',
        entityId: receipt._id.toString(),
        correlationId: res.locals.correlationId as string | undefined,
        afterSnapshot: {
          receiptNumber: receipt.receiptNumber,
          reprintCount: receipt.reprintCount,
        },
      });

      sendSuccess(
        res,
        { receipt, isDuplicateCopy: true },
        'Receipt marked for duplicate copy reprint'
      );
    } catch (err) {
      next(err);
    }
  }

  static async downloadPdf(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = String(req.params.id);
      if (!Types.ObjectId.isValid(id)) {
        throw new ValidationError('Invalid receipt ID');
      }

      const receipt = await ReceiptModel.findOne({
        _id: new Types.ObjectId(id),
        orgId: req.orgContext!.orgId,
      }).exec();

      if (!receipt) {
        throw new NotFoundError('Receipt not found');
      }

      const format: ReceiptFormat =
        req.query.format === 'thermal' ? 'thermal' : 'a5';
      const lang: ReceiptLanguage = req.query.lang === 'en' ? 'en' : 'bn';
      const isDuplicateCopy =
        req.query.duplicate === 'true' || receipt.reprintCount > 0;

      const pdfBuffer = await ReceiptPdfService.generatePdfBuffer(receipt, {
        format,
        lang,
        isDuplicateCopy,
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${receipt.receiptNumber}.pdf"`
      );
      res.send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  }
}
