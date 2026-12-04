import mongoose, { Document, Schema, Types } from 'mongoose';
import { MembershipStatus, OrgRole, Permission } from '../constants/roles';

export interface IOrganizationMembership extends Document {
  orgId: Types.ObjectId;
  userId: Types.ObjectId;
  role: OrgRole;
  permissions: Permission[];
  status: MembershipStatus;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const organizationMembershipSchema = new Schema<IOrganizationMembership>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    role: {
      type: String,
      enum: Object.values(OrgRole),
      required: true,
    },
    permissions: {
      type: [String],
      enum: Object.values(Permission),
      default: [],
    },
    status: {
      type: String,
      enum: Object.values(MembershipStatus),
      default: MembershipStatus.ACTIVE,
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
    collection: 'organization_memberships',
  }
);

organizationMembershipSchema.index({ orgId: 1, userId: 1 }, { unique: true });
organizationMembershipSchema.index({ userId: 1, status: 1 });
organizationMembershipSchema.index({ orgId: 1, role: 1, status: 1 });

export const OrganizationMembershipModel = mongoose.model<IOrganizationMembership>(
  'OrganizationMembership',
  organizationMembershipSchema
);
