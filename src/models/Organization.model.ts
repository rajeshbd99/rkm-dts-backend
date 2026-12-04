import mongoose, { Document, Schema, Types } from 'mongoose';
import { OrgStatus } from '../constants/roles';

export interface IOrganization extends Document {
  organizationCode: string;
  nameBn: string;
  nameEn: string;
  organizationType: 'HEADQUARTERS' | 'BRANCH' | 'SUB_CENTER';
  parentOrganizationId?: Types.ObjectId | null;
  status: OrgStatus;
  profile: {
    address?: string;
    phone?: string;
    email?: string;
    timezone: string;
    currency: string;
  };
  receiptSettings: {
    resetPolicy: 'ANNUAL' | 'CONTINUOUS';
    occasionalSeries: string;
    monthlySeries: string;
  };
  featureFlags: {
    expensesEnabled: boolean;
    autoApplyDonorCredit: boolean;
  };
  approvalThresholds: {
    highValueCorrectionPaisa: number;
  };
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const organizationSchema = new Schema<IOrganization>(
  {
    organizationCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      minlength: 2,
      maxlength: 20,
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
    organizationType: {
      type: String,
      enum: ['HEADQUARTERS', 'BRANCH', 'SUB_CENTER'],
      default: 'BRANCH',
      required: true,
    },
    parentOrganizationId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      default: null,
    },
    status: {
      type: String,
      enum: Object.values(OrgStatus),
      default: OrgStatus.PENDING_SETUP,
      required: true,
    },
    profile: {
      address: { type: String, trim: true, maxlength: 300 },
      phone: { type: String, trim: true, maxlength: 30 },
      email: { type: String, trim: true, lowercase: true, maxlength: 200 },
      timezone: { type: String, default: 'Asia/Dhaka' },
      currency: { type: String, default: 'BDT' },
    },
    receiptSettings: {
      resetPolicy: {
        type: String,
        enum: ['ANNUAL', 'CONTINUOUS'],
        default: 'ANNUAL',
      },
      occasionalSeries: { type: String, default: 'OD', trim: true, uppercase: true },
      monthlySeries: { type: String, default: 'MD', trim: true, uppercase: true },
    },
    featureFlags: {
      expensesEnabled: { type: Boolean, default: false },
      autoApplyDonorCredit: { type: Boolean, default: true },
    },
    approvalThresholds: {
      highValueCorrectionPaisa: { type: Number, default: 5000000 }, // 50,000 BDT default
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'organizations',
  }
);

organizationSchema.index({ status: 1 });
organizationSchema.index({ parentOrganizationId: 1 });

export const OrganizationModel = mongoose.model<IOrganization>(
  'Organization',
  organizationSchema
);
