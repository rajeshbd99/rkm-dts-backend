import mongoose, { Document, Schema, Types } from 'mongoose';

export enum CorrectionEntityType {
  PAYMENT = 'PAYMENT',
  MONTHLY_DUE = 'MONTHLY_DUE',
  SUBSCRIPTION = 'SUBSCRIPTION',
}

export enum CorrectionStatus {
  PENDING = 'PENDING',
  PENDING_SECOND_APPROVAL = 'PENDING_SECOND_APPROVAL',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

export interface ICorrectionRequest extends Document {
  orgId: Types.ObjectId;
  entityType: CorrectionEntityType;
  entityId: Types.ObjectId;
  originalSnapshot: Record<string, unknown>;
  requestedChanges: Record<string, unknown>;
  amountDeltaPaisa: number;
  requiresSecondApproval: boolean;
  resolutionAction?: string;
  reason: string;
  status: CorrectionStatus;
  requestedBy: Types.ObjectId;
  requestedAt: Date;
  firstApprovedBy?: Types.ObjectId | null;
  firstApprovedAt?: Date | null;
  firstApprovalReason?: string;
  secondApprovedBy?: Types.ObjectId | null;
  secondApprovedAt?: Date | null;
  secondApprovalReason?: string;
  rejectedBy?: Types.ObjectId | null;
  rejectedAt?: Date | null;
  rejectionReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const correctionRequestSchema = new Schema<ICorrectionRequest>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    entityType: {
      type: String,
      enum: Object.values(CorrectionEntityType),
      required: true,
    },
    entityId: {
      type: Schema.Types.ObjectId,
      required: true,
    },
    originalSnapshot: {
      type: Schema.Types.Mixed,
      required: true,
    },
    requestedChanges: {
      type: Schema.Types.Mixed,
      required: true,
    },
    amountDeltaPaisa: {
      type: Number,
      default: 0,
      required: true,
    },
    requiresSecondApproval: {
      type: Boolean,
      default: false,
      required: true,
    },
    resolutionAction: {
      type: String,
      trim: true,
      maxlength: 120,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 500,
    },
    status: {
      type: String,
      enum: Object.values(CorrectionStatus),
      default: CorrectionStatus.PENDING,
      required: true,
    },
    requestedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    requestedAt: {
      type: Date,
      required: true,
    },
    firstApprovedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    firstApprovedAt: {
      type: Date,
      default: null,
    },
    firstApprovalReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    secondApprovedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    secondApprovedAt: {
      type: Date,
      default: null,
    },
    secondApprovalReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    rejectedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    rejectedAt: {
      type: Date,
      default: null,
    },
    rejectionReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
  },
  {
    timestamps: true,
    collection: 'correction_requests',
  }
);

correctionRequestSchema.index({ orgId: 1, status: 1, createdAt: -1 });
correctionRequestSchema.index({ orgId: 1, entityType: 1, entityId: 1 });

export const CorrectionRequestModel = mongoose.model<ICorrectionRequest>(
  'CorrectionRequest',
  correctionRequestSchema
);
