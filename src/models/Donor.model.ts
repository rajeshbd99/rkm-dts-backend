import mongoose, { Document, Schema, Types } from 'mongoose';

export enum DonorStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  MERGED = 'MERGED',
}

export interface IDonor extends Document {
  orgId: Types.ObjectId;
  donorCode: string;
  name: string;
  normalizedName: string;
  phone?: string;
  normalizedPhone?: string;
  alternatePhone?: string;
  normalizedAlternatePhone?: string;
  email?: string;
  profession?: string;
  address?: string;
  area?: string;
  upazila?: string;
  district?: string;
  division?: string;
  notes?: string;
  communicationConsent: boolean;
  status: DonorStatus;
  assignedCollectorId?: Types.ObjectId | null;
  hasFinancialHistory: boolean;
  creditBalancePaisa: number;
  mergedIntoDonorId?: Types.ObjectId | null;
  mergedAt?: Date | null;
  mergedBy?: Types.ObjectId | null;
  mergeReason?: string;
  createdBy: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const donorSchema = new Schema<IDonor>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    donorCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 160,
    },
    normalizedName: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    phone: {
      type: String,
      trim: true,
      maxlength: 25,
    },
    normalizedPhone: {
      type: String,
      trim: true,
      maxlength: 20,
    },
    alternatePhone: {
      type: String,
      trim: true,
      maxlength: 25,
    },
    normalizedAlternatePhone: {
      type: String,
      trim: true,
      maxlength: 20,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 200,
    },
    profession: {
      type: String,
      trim: true,
      maxlength: 120,
    },
    address: {
      type: String,
      trim: true,
      maxlength: 350,
    },
    area: {
      type: String,
      trim: true,
      maxlength: 120,
    },
    upazila: {
      type: String,
      trim: true,
      maxlength: 120,
    },
    district: {
      type: String,
      trim: true,
      maxlength: 120,
    },
    division: {
      type: String,
      trim: true,
      maxlength: 120,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
    communicationConsent: {
      type: Boolean,
      default: true,
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(DonorStatus),
      default: DonorStatus.ACTIVE,
      required: true,
    },
    assignedCollectorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    hasFinancialHistory: {
      type: Boolean,
      default: false,
      required: true,
    },
    creditBalancePaisa: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    mergedIntoDonorId: {
      type: Schema.Types.ObjectId,
      ref: 'Donor',
      default: null,
    },
    mergedAt: {
      type: Date,
      default: null,
    },
    mergedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    mergeReason: {
      type: String,
      trim: true,
      maxlength: 500,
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
    collection: 'donors',
  }
);

// Unique Donor ID within each organization
donorSchema.index({ orgId: 1, donorCode: 1 }, { unique: true });
// Phone is intentionally NOT unique (family members may share a phone number)
donorSchema.index({ orgId: 1, normalizedPhone: 1 });
donorSchema.index({ orgId: 1, normalizedName: 1 });
donorSchema.index({ orgId: 1, status: 1, createdAt: -1 });
donorSchema.index({ orgId: 1, district: 1, area: 1 });
donorSchema.index({ orgId: 1, assignedCollectorId: 1 });

export const DonorModel = mongoose.model<IDonor>('Donor', donorSchema);
