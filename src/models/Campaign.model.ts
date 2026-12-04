import mongoose, { Document, Schema, Types } from 'mongoose';

export enum CampaignStatus {
  PLANNED = 'PLANNED',
  ACTIVE = 'ACTIVE',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export interface ICampaign extends Document {
  orgId: Types.ObjectId;
  nameBn: string;
  nameEn: string;
  description?: string;
  donationHeadId: Types.ObjectId;
  startDate: Date;
  endDate?: Date | null;
  status: CampaignStatus;
  targetAmountPaisa?: number | null;
  createdBy: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const campaignSchema = new Schema<ICampaign>(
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
      maxlength: 200,
    },
    nameEn: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 600,
    },
    donationHeadId: {
      type: Schema.Types.ObjectId,
      ref: 'DonationHead',
      required: true,
    },
    startDate: {
      type: Date,
      required: true,
    },
    endDate: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: Object.values(CampaignStatus),
      default: CampaignStatus.ACTIVE,
      required: true,
    },
    targetAmountPaisa: {
      type: Number,
      min: 0,
      default: null,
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
    collection: 'campaigns',
  }
);

campaignSchema.index({ orgId: 1, status: 1, startDate: -1 });
campaignSchema.index({ orgId: 1, donationHeadId: 1 });

export const CampaignModel = mongoose.model<ICampaign>('Campaign', campaignSchema);
