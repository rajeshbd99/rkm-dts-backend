import { NextFunction, Request, Response } from 'express';
import { MonthlyPaymentService } from '../services/MonthlyPaymentService';
import { sendSuccess } from '../utils/apiResponse';
import {
  applyDonorCreditSchema,
  createMonthlyPaymentSchema,
  listMonthlyPaymentsQuerySchema,
  previewMonthlyPaymentSchema,
} from '../validators/monthly.validator';

export class MonthlyPaymentController {
  static async preview(req: Request, res: Response, next: NextFunction) {
    try {
      const input = previewMonthlyPaymentSchema.parse(req.body);
      const data = await MonthlyPaymentService.previewAllocation(
        req.orgContext!.orgId,
        input
      );
      return sendSuccess(res, data, 'Allocation preview calculated');
    } catch (err) {
      return next(err);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const input = createMonthlyPaymentSchema.parse(req.body);
      const data = await MonthlyPaymentService.recordPayment(
        req.orgContext!.orgId,
        input,
        req.authUser!.id,
        req.authUser!.name,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      return sendSuccess(
        res,
        data,
        data.idempotentReplay
          ? 'Monthly payment already finalized (idempotent replay)'
          : 'Monthly payment finalized',
        data.idempotentReplay ? 200 : 201
      );
    } catch (err) {
      return next(err);
    }
  }

  static async applyCredit(req: Request, res: Response, next: NextFunction) {
    try {
      const input = applyDonorCreditSchema.parse(req.body);
      const data = await MonthlyPaymentService.applyDonorCredit(
        req.orgContext!.orgId,
        input,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      return sendSuccess(res, data, 'Donor credit applied');
    } catch (err) {
      return next(err);
    }
  }

  static async creditSummary(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await MonthlyPaymentService.getDonorCreditSummary(
        req.orgContext!.orgId,
        String(req.params.donorId)
      );
      return sendSuccess(res, data, 'Donor credit summary retrieved');
    } catch (err) {
      return next(err);
    }
  }

  static async reconcileCredit(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await MonthlyPaymentService.reconcileDonorCreditBalance(
        req.orgContext!.orgId,
        String(req.params.donorId)
      );
      return sendSuccess(res, data, 'Donor credit reconciliation completed');
    } catch (err) {
      return next(err);
    }
  }

  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const query = listMonthlyPaymentsQuerySchema.parse(req.query);
      const data = await MonthlyPaymentService.listMonthlyPayments(
        req.orgContext!.orgId,
        query,
        req.authUser!.id,
        req.orgContext!.role
      );
      return sendSuccess(res, data, 'Monthly payments retrieved');
    } catch (err) {
      return next(err);
    }
  }
}
