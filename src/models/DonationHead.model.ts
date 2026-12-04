import mongoose, { Document, Schema, Types } from 'mongoose';

export enum DonationHeadStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}

export interface IDonationHead extends Document {
  orgId: Types.ObjectId;
  nameBn: string;
  nameEn: string;
  description?: string;
  status: DonationHeadStatus;
  createdBy: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const donationHeadSchema = new Schema<IDonationHead>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    nameBn: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    nameEn: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    status: {
      type: String,
      enum: Object.values(DonationHeadStatus),
      default: DonationHeadStatus.ACTIVE,
      required: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
    collection: 'donation_heads',
  }
);

donationHeadSchema.index({ orgId: 1, nameEn: 1 }, { unique: true });
donationHeadSchema.index({ orgId: 1, status: 1 });

export const DonationHeadModel = mongoose.model<IDonationHead>(
  'DonationHead',
  donationHeadSchema
);
