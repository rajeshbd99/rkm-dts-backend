import { Router } from 'express';
import { Permission } from '../constants/roles';
import { Phase7Controller } from '../controllers/Phase7Controller';
import {
  authenticate,
  requireDeveloper,
  requireOrgContext,
  requirePermission,
} from '../middleware/auth';

export const dashboardRouter = Router();
dashboardRouter.get(
  '/developer',
  authenticate,
  requireDeveloper,
  Phase7Controller.developerDashboard
);
dashboardRouter.get(
  '/org',
  authenticate,
  requireOrgContext,
  Phase7Controller.orgDashboard
);

export const reportRouter = Router();
reportRouter.use(authenticate, requireOrgContext);
reportRouter.get(
  '/',
  requirePermission(Permission.REPORT_READ),
  Phase7Controller.reports
);

export const notificationRouter = Router();
notificationRouter.use(authenticate, requireOrgContext);
notificationRouter.get('/', Phase7Controller.listNotifications);
notificationRouter.post('/read-all', Phase7Controller.markAllNotificationsRead);
notificationRouter.post(
  '/:notificationId/read',
  Phase7Controller.markNotificationRead
);
notificationRouter.post(
  '/run-reminders',
  requirePermission(Permission.ORG_PROFILE_WRITE),
  Phase7Controller.runReminders
);

export const whatsappRouter = Router();
whatsappRouter.use(authenticate, requireOrgContext);
whatsappRouter.post(
  '/prepare',
  requirePermission(Permission.DONOR_READ),
  Phase7Controller.prepareWhatsApp
);
