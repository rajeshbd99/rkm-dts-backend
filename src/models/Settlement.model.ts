import mongoose, { Document, Schema, Types } from 'mongoose';

export enum SettlementStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

export interface ISettlement extends Document {
  orgId: Types.ObjectId;
  settlementCode: string;
  collectorId: Types.ObjectId;
  periodStart: Date;
  periodEnd: Date;
  paymentIds: Types.ObjectId[];
  recordedTotalPaisa: number;
  handedOverAmountPaisa: number;
  discrepancyPaisa: number;
  receiverName: string;
  notes?: string;
  status: SettlementStatus;
  submittedBy: Types.ObjectId;
  submittedAt: Date;
  approvedBy?: Types.ObjectId | null;
  approvedAt?: Date | null;
  rejectedBy?: Types.ObjectId | null;
  rejectedAt?: Date | null;
  reviewReason?: string;
  idempotencyKey: string;
  requestHash: string;
  createdAt: Date;
  updatedAt: Date;
}

const settlementSchema = new Schema<ISettlement>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    settlementCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    collectorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    periodStart: {
      type: Date,
      required: true,
    },
    periodEnd: {
      type: Date,
      required: true,
    },
    paymentIds: [
      {
        type: Schema.Types.ObjectId,
        ref: 'Payment',
        required: true,
      },
    ],
    recordedTotalPaisa: {
      type: Number,
      required: true,
      min: 1,
    },
    handedOverAmountPaisa: {
      type: Number,
      required: true,
      min: 0,
    },
    discrepancyPaisa: {
      type: Number,
      required: true,
    },
    receiverName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    status: {
      type: String,
      enum: Object.values(SettlementStatus),
      default: SettlementStatus.PENDING,
      required: true,
    },
    submittedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    submittedAt: {
      type: Date,
      required: true,
    },
    approvedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    approvedAt: {
      type: Date,
      default: null,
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
    reviewReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    idempotencyKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    requestHash: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
  },
  {
    timestamps: true,
    collection: 'settlements',
  }
);

settlementSchema.index({ orgId: 1, settlementCode: 1 }, { unique: true });
settlementSchema.index({ orgId: 1, idempotencyKey: 1 }, { unique: true });
settlementSchema.index({ orgId: 1, collectorId: 1, status: 1 });

export const SettlementModel = mongoose.model<ISettlement>(
  'Settlement',
  settlementSchema
);
