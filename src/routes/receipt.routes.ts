import { Router } from 'express';
import { Permission } from '../constants/roles';
import { ReceiptController } from '../controllers/ReceiptController';
import {
  authenticate,
  requireOrgContext,
  requirePermission,
} from '../middleware/auth';

export const receiptRouter = Router();

receiptRouter.use(authenticate, requireOrgContext);

receiptRouter.get(
  '/:id',
  requirePermission(Permission.DONOR_READ),
  ReceiptController.getById
);
receiptRouter.post(
  '/:id/reprint',
  requirePermission(Permission.PAYMENT_WRITE),
  ReceiptController.reprint
);
receiptRouter.get(
  '/:id/pdf',
  requirePermission(Permission.DONOR_READ),
  ReceiptController.downloadPdf
);
