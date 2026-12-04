import mongoose, { Document, Schema, Types } from 'mongoose';

export enum AllocationSourceType {
  PAYMENT = 'PAYMENT',
  CREDIT = 'CREDIT',
}

export interface IPaymentAllocation extends Document {
  orgId: Types.ObjectId;
  paymentId?: Types.ObjectId | null;
  donorId: Types.ObjectId;
  subscriptionId: Types.ObjectId;
  monthlyDueId: Types.ObjectId;
  monthKey: string;
  allocatedAmountPaisa: number;
  sourceType: AllocationSourceType;
  dueRemainingBeforePaisa: number;
  dueRemainingAfterPaisa: number;
  allocatedAt: Date;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const paymentAllocationSchema = new Schema<IPaymentAllocation>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    paymentId: {
      type: Schema.Types.ObjectId,
      ref: 'Payment',
      default: null,
    },
    donorId: {
      type: Schema.Types.ObjectId,
      ref: 'Donor',
      required: true,
    },
    subscriptionId: {
      type: Schema.Types.ObjectId,
      ref: 'Subscription',
      required: true,
    },
    monthlyDueId: {
      type: Schema.Types.ObjectId,
      ref: 'MonthlyDue',
      required: true,
    },
    monthKey: {
      type: String,
      required: true,
      match: /^\d{4}-(0[1-9]|1[0-2])$/,
    },
    allocatedAmountPaisa: {
      type: Number,
      required: true,
      min: 1,
    },
    sourceType: {
      type: String,
      enum: Object.values(AllocationSourceType),
      required: true,
    },
    dueRemainingBeforePaisa: {
      type: Number,
      required: true,
      min: 0,
    },
    dueRemainingAfterPaisa: {
      type: Number,
      required: true,
      min: 0,
    },
    allocatedAt: {
      type: Date,
      required: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'payment_allocations',
  }
);

paymentAllocationSchema.index({ orgId: 1, paymentId: 1 });
paymentAllocationSchema.index({ orgId: 1, monthlyDueId: 1 });
paymentAllocationSchema.index({ orgId: 1, donorId: 1, monthKey: 1 });

export const PaymentAllocationModel = mongoose.model<IPaymentAllocation>(
  'PaymentAllocation',
  paymentAllocationSchema
);
