import { NextFunction, Request, Response } from 'express';
import { DashboardService } from '../services/DashboardService';
import { NotificationService } from '../services/NotificationService';
import { ReportService } from '../services/ReportService';
import { WhatsAppService } from '../services/WhatsAppService';
import { sendSuccess } from '../utils/apiResponse';
import {
  listNotificationsQuerySchema,
  prepareWhatsAppSchema,
  reportQuerySchema,
} from '../validators/phase7.validator';

export class Phase7Controller {
  // Dashboards
  static async orgDashboard(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await DashboardService.getOrgDashboard(
        req.orgContext!.orgId,
        req.authUser!.id,
        req.orgContext!.role
      );
      return sendSuccess(res, data, 'Dashboard metrics retrieved');
    } catch (err) {
      return next(err);
    }
  }

  static async developerDashboard(
    _req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const data = await DashboardService.getDeveloperDashboard();
      return sendSuccess(res, data, 'Developer dashboard retrieved');
    } catch (err) {
      return next(err);
    }
  }

  // Reports & Dynamic Exports
  static async reports(req: Request, res: Response, next: NextFunction) {
    try {
      const query = reportQuerySchema.parse(req.query);
      if (query.format === 'json') {
        const data = await ReportService.generateReportData(
          req.orgContext!.orgId,
          query,
          req.authUser!.id,
          req.orgContext!.role
        );
        return sendSuccess(res, data, 'Report generated');
      }

      const exported = await ReportService.exportReportBuffer(
        req.orgContext!.orgId,
        query,
        query.format,
        query.lang,
        req.authUser!.id,
        req.orgContext!.role
      );
      res.setHeader('Content-Type', exported.contentType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${exported.filename}"`
      );
      return res.status(200).send(exported.buffer);
    } catch (err) {
      return next(err);
    }
  }

  // Notifications
  static async listNotifications(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const query = listNotificationsQuerySchema.parse(req.query);
      const data = await NotificationService.listForUser(
        req.orgContext!.orgId,
        req.authUser!.id,
        query
      );
      return sendSuccess(res, data, 'Notifications retrieved');
    } catch (err) {
      return next(err);
    }
  }

  static async markNotificationRead(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const data = await NotificationService.markRead(
        req.orgContext!.orgId,
        req.authUser!.id,
        String(req.params.notificationId)
      );
      return sendSuccess(res, data, 'Notification marked as read');
    } catch (err) {
      return next(err);
    }
  }

  static async markAllNotificationsRead(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const data = await NotificationService.markAllRead(
        req.orgContext!.orgId,
        req.authUser!.id
      );
      return sendSuccess(res, data, 'All notifications marked as read');
    } catch (err) {
      return next(err);
    }
  }

  static async runReminders(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await NotificationService.runDueReminderJobForOrg(
        req.orgContext!.orgId,
        { triggeredBy: 'MANUAL_ADMIN' }
      );
      return sendSuccess(res, data, 'Due reminder job executed');
    } catch (err) {
      return next(err);
    }
  }

  // WhatsApp Click-to-Chat
  static async prepareWhatsApp(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const input = prepareWhatsAppSchema.parse(req.body);
      const data = await WhatsAppService.prepareClickToChat(
        req.orgContext!.orgId,
        input
      );
      return sendSuccess(res, data, 'WhatsApp Click-to-Chat URL prepared');
    } catch (err) {
      return next(err);
    }
  }
}
