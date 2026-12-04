import mongoose, { Document, Schema, Types } from 'mongoose';

export enum AssignmentScopeType {
  ALL = 'ALL',
  AREA = 'AREA',
  DONOR = 'DONOR',
}

export interface IModeratorAssignment extends Document {
  orgId: Types.ObjectId;
  moderatorUserId: Types.ObjectId;
  scopeType: AssignmentScopeType;
  areas: string[];
  donorIds: Types.ObjectId[];
  isActive: boolean;
  notes?: string;
  assignedBy: Types.ObjectId;
  assignedAt: Date;
  revokedBy?: Types.ObjectId | null;
  revokedAt?: Date | null;
  revokeReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const moderatorAssignmentSchema = new Schema<IModeratorAssignment>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    moderatorUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    scopeType: {
      type: String,
      enum: Object.values(AssignmentScopeType),
      required: true,
    },
    areas: [{ type: String, trim: true, lowercase: true }],
    donorIds: [{ type: Schema.Types.ObjectId, ref: 'Donor' }],
    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },
    notes: { type: String, trim: true, maxlength: 500 },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    assignedAt: { type: Date, required: true },
    revokedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    revokedAt: { type: Date, default: null },
    revokeReason: { type: String, trim: true, maxlength: 500 },
  },
  {
    timestamps: true,
    collection: 'moderator_assignments',
  }
);

moderatorAssignmentSchema.index({ orgId: 1, moderatorUserId: 1, isActive: 1 });

export const ModeratorAssignmentModel = mongoose.model<IModeratorAssignment>(
  'ModeratorAssignment',
  moderatorAssignmentSchema
);
