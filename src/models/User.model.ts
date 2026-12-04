import mongoose, { Document, Schema } from 'mongoose';
import { PlatformRole, UserStatus } from '../constants/roles';

export interface IUser extends Document {
  name: string;
  email: string;
  phone?: string;
  passwordHash: string;
  platformRole: PlatformRole;
  status: UserStatus;
  preferredLanguage: 'bn' | 'en';
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 200,
    },
    phone: {
      type: String,
      trim: true,
      maxlength: 20,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    platformRole: {
      type: String,
      enum: Object.values(PlatformRole),
      default: PlatformRole.USER,
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(UserStatus),
      default: UserStatus.ACTIVE,
      required: true,
    },
    preferredLanguage: {
      type: String,
      enum: ['bn', 'en'],
      default: 'bn',
    },
    lastLoginAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
    collection: 'users',
  }
);

userSchema.index({ status: 1 });

export const UserModel = mongoose.model<IUser>('User', userSchema);
