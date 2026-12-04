import { NextFunction, Request, Response } from 'express';
import { CorrectionService } from '../services/CorrectionService';
import { PeriodLockService } from '../services/PeriodLockService';
import { ReversalService } from '../services/ReversalService';
import { WaiverService } from '../services/WaiverService';
import { sendSuccess } from '../utils/apiResponse';
import {
  closePeriodSchema,
  createWaiverSchema,
  listCorrectionsQuerySchema,
  listReversalsQuerySchema,
  listWaiversQuerySchema,
  reopenPeriodSchema,
  reversePaymentSchema,
  reviewCorrectionSchema,
  submitCorrectionSchema,
} from '../validators/financialControl.validator';

export class FinancialControlController {
  // Waivers
  static async approveWaiver(req: Request, res: Response, next: NextFunction) {
    try {
      const input = createWaiverSchema.parse(req.body);
      const data = await WaiverService.approveWaiver(
        req.orgContext!.orgId,
        input,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      return sendSuccess(
        res,
        data,
        data.idempotentReplay ? 'Waiver already approved (replay)' : 'Waiver approved',
        data.idempotentReplay ? 200 : 201
      );
    } catch (err) {
      return next(err);
    }
  }

  static async listWaivers(req: Request, res: Response, next: NextFunction) {
    try {
      const query = listWaiversQuerySchema.parse(req.query);
      const data = await WaiverService.list(req.orgContext!.orgId, query);
      return sendSuccess(res, data, 'Waivers retrieved');
    } catch (err) {
      return next(err);
    }
  }

  // Correction Requests
  static async submitCorrection(req: Request, res: Response, next: NextFunction) {
    try {
      const input = submitCorrectionSchema.parse(req.body);
      const data = await CorrectionService.submit(
        req.orgContext!.orgId,
        input,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      const isReplay = Boolean((data as { idempotentReplay?: boolean }).idempotentReplay);
      return sendSuccess(
        res,
        data,
        isReplay ? 'Correction request replayed' : 'Correction request submitted',
        isReplay ? 200 : 201
      );
    } catch (err) {
      return next(err);
    }
  }

  static async approveCorrection(req: Request, res: Response, next: NextFunction) {
    try {
      const input = reviewCorrectionSchema.parse(req.body);
      const data = await CorrectionService.approve(
        req.orgContext!.orgId,
        String(req.params.requestId),
        input,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      return sendSuccess(res, data, 'Correction request approved');
    } catch (err) {
      return next(err);
    }
  }

  static async rejectCorrection(req: Request, res: Response, next: NextFunction) {
    try {
      const input = reviewCorrectionSchema.parse(req.body);
      const data = await CorrectionService.reject(
        req.orgContext!.orgId,
        String(req.params.requestId),
        input,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      return sendSuccess(res, data, 'Correction request rejected');
    } catch (err) {
      return next(err);
    }
  }

  static async listCorrections(req: Request, res: Response, next: NextFunction) {
    try {
      const query = listCorrectionsQuerySchema.parse(req.query);
      const data = await CorrectionService.list(
        req.orgContext!.orgId,
        query,
        req.authUser!.id,
        req.orgContext!.role
      );
      return sendSuccess(res, data, 'Correction requests retrieved');
    } catch (err) {
      return next(err);
    }
  }

  // Payment Reversals
  static async reversePayment(req: Request, res: Response, next: NextFunction) {
    try {
      const input = reversePaymentSchema.parse(req.body);
      const data = await ReversalService.reversePayment(
        req.orgContext!.orgId,
        String(req.params.paymentId),
        input,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      return sendSuccess(
        res,
        data,
        data.idempotentReplay ? 'Payment reversal replayed' : 'Payment reversed',
        data.idempotentReplay ? 200 : 201
      );
    } catch (err) {
      return next(err);
    }
  }

  static async listReversals(req: Request, res: Response, next: NextFunction) {
    try {
      const query = listReversalsQuerySchema.parse(req.query);
      const data = await ReversalService.list(req.orgContext!.orgId, query);
      return sendSuccess(res, data, 'Payment reversals retrieved');
    } catch (err) {
      return next(err);
    }
  }

  // Period Closing & Reopening
  static async closePeriod(req: Request, res: Response, next: NextFunction) {
    try {
      const input = closePeriodSchema.parse(req.body);
      const data = await PeriodLockService.closePeriod(
        req.orgContext!.orgId,
        input,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      const isReplay = Boolean((data as { idempotentReplay?: boolean }).idempotentReplay);
      return sendSuccess(
        res,
        data,
        isReplay ? 'Financial period close replayed' : 'Financial period closed',
        isReplay ? 200 : 201
      );
    } catch (err) {
      return next(err);
    }
  }

  static async reopenPeriod(req: Request, res: Response, next: NextFunction) {
    try {
      const input = reopenPeriodSchema.parse(req.body);
      const data = await PeriodLockService.reopenPeriod(
        req.orgContext!.orgId,
        String(req.params.lockId),
        input,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      return sendSuccess(res, data, 'Financial period reopened');
    } catch (err) {
      return next(err);
    }
  }

  static async listPeriods(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await PeriodLockService.list(req.orgContext!.orgId);
      return sendSuccess(res, data, 'Financial periods retrieved');
    } catch (err) {
      return next(err);
    }
  }
}
