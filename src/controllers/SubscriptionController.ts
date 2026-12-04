import { NextFunction, Request, Response } from 'express';
import { SubscriptionService } from '../services/SubscriptionService';
import { sendSuccess } from '../utils/apiResponse';
import {
  createSubscriptionSchema,
  listSubscriptionsQuerySchema,
  subscriptionLifecycleSchema,
  updateSubscriptionSchema,
} from '../validators/monthly.validator';

export class SubscriptionController {
  static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const input = createSubscriptionSchema.parse(req.body);
      const data = await SubscriptionService.create(
        req.orgContext!.orgId,
        input,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      return sendSuccess(res, data, 'Subscription created', 201);
    } catch (err) {
      return next(err);
    }
  }

  static async list(req: Request, res: Response, next: NextFunction) {
    try {
      const query = listSubscriptionsQuerySchema.parse(req.query);
      const data = await SubscriptionService.list(
        req.orgContext!.orgId,
        query,
        req.authUser!.id,
        req.orgContext!.role
      );
      return sendSuccess(res, data, 'Subscriptions retrieved');
    } catch (err) {
      return next(err);
    }
  }

  static async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await SubscriptionService.getById(
        req.orgContext!.orgId,
        String(req.params.subscriptionId),
        req.authUser!.id,
        req.orgContext!.role
      );
      return sendSuccess(res, data, 'Subscription details retrieved');
    } catch (err) {
      return next(err);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction) {
    try {
      const input = updateSubscriptionSchema.parse(req.body);
      const data = await SubscriptionService.update(
        req.orgContext!.orgId,
        String(req.params.subscriptionId),
        input,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      return sendSuccess(res, data, 'Subscription updated');
    } catch (err) {
      return next(err);
    }
  }

  static async pause(req: Request, res: Response, next: NextFunction) {
    try {
      const input = subscriptionLifecycleSchema.parse(req.body ?? {});
      const data = await SubscriptionService.pause(
        req.orgContext!.orgId,
        String(req.params.subscriptionId),
        input,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      return sendSuccess(res, data, 'Subscription paused');
    } catch (err) {
      return next(err);
    }
  }

  static async resume(req: Request, res: Response, next: NextFunction) {
    try {
      const input = subscriptionLifecycleSchema.parse(req.body ?? {});
      const data = await SubscriptionService.resume(
        req.orgContext!.orgId,
        String(req.params.subscriptionId),
        input,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      return sendSuccess(res, data, 'Subscription resumed');
    } catch (err) {
      return next(err);
    }
  }

  static async cancel(req: Request, res: Response, next: NextFunction) {
    try {
      const input = subscriptionLifecycleSchema.parse(req.body ?? {});
      const data = await SubscriptionService.cancel(
        req.orgContext!.orgId,
        String(req.params.subscriptionId),
        input,
        req.authUser!.id,
        req.orgContext!.role,
        res.locals.correlationId as string | undefined
      );
      return sendSuccess(res, data, 'Subscription cancelled');
    } catch (err) {
      return next(err);
    }
  }
}
