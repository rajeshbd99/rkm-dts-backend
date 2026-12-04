import { Router } from 'express';
import multer from 'multer';
import { Permission } from '../constants/roles';
import { DonorController } from '../controllers/DonorController';
import { ValidationError } from '../errors/AppError';
import {
  authenticate,
  requireOrgContext,
  requirePermission,
} from '../middleware/auth';

const uploadInMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 }, // 2 MB max in-memory CSV/Excel
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'text/csv',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ];
    if (
      allowed.includes(file.mimetype) ||
      /\.(csv|xlsx|xls)$/i.test(file.originalname)
    ) {
      cb(null, true);
    } else {
      cb(new ValidationError('Only CSV or Excel (.xlsx, .xls) files are allowed'));
    }
  },
});

export const donorRouter = Router();

donorRouter.use(authenticate, requireOrgContext);

donorRouter.get(
  '/',
  requirePermission(Permission.DONOR_READ),
  DonorController.list
);

donorRouter.post(
  '/check-duplicates',
  requirePermission(Permission.DONOR_WRITE),
  DonorController.checkDuplicates
);

donorRouter.post(
  '/',
  requirePermission(Permission.DONOR_WRITE),
  DonorController.create
);

// Admin-only donor merge & import (requires USER_WRITE / Admin-level permission)
donorRouter.post(
  '/merge',
  requirePermission(Permission.USER_WRITE),
  DonorController.merge
);

donorRouter.post(
  '/import/preview',
  requirePermission(Permission.USER_WRITE),
  uploadInMemory.single('file'),
  DonorController.previewImport
);

donorRouter.post(
  '/import/commit',
  requirePermission(Permission.USER_WRITE),
  DonorController.commitImport
);

donorRouter.get(
  '/:id',
  requirePermission(Permission.DONOR_READ),
  DonorController.getById
);

donorRouter.patch(
  '/:id',
  requirePermission(Permission.DONOR_WRITE),
  DonorController.update
);

donorRouter.delete(
  '/:id',
  requirePermission(Permission.USER_WRITE),
  DonorController.deactivate
);
