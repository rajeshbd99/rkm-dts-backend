import mongoose, { Document, Schema, Types } from 'mongoose';

export enum NotificationCategory {
  DUE_REMINDER = 'DUE_REMINDER',
  OVERDUE_ALERT = 'OVERDUE_ALERT',
  DONATION = 'DONATION',
  WAIVER = 'WAIVER',
  CORRECTION = 'CORRECTION',
  REVERSAL = 'REVERSAL',
  SETTLEMENT = 'SETTLEMENT',
  PERIOD_LOCK = 'PERIOD_LOCK',
  SYSTEM = 'SYSTEM',
}

export interface INotification extends Document {
  orgId: Types.ObjectId;
  recipientUserId: Types.ObjectId;
  category: NotificationCategory;
  titleBn: string;
  titleEn: string;
  bodyBn: string;
  bodyEn: string;
  deepLinkRoute: string;
  entityType?: string;
  entityId?: string;
  isRead: boolean;
  readAt?: Date | null;
  dedupeKey?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    recipientUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    category: {
      type: String,
      enum: Object.values(NotificationCategory),
      required: true,
    },
    titleBn: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    titleEn: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    bodyBn: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    bodyEn: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    deepLinkRoute: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    entityType: {
      type: String,
      trim: true,
      maxlength: 80,
    },
    entityId: {
      type: String,
      trim: true,
      maxlength: 80,
    },
    isRead: {
      type: Boolean,
      default: false,
      required: true,
    },
    readAt: {
      type: Date,
      default: null,
    },
    dedupeKey: {
      type: String,
      default: null,
      trim: true,
      maxlength: 160,
    },
  },
  {
    timestamps: true,
    collection: 'notifications',
  }
);

notificationSchema.index({ orgId: 1, recipientUserId: 1, isRead: 1, createdAt: -1 });
notificationSchema.index(
  { orgId: 1, recipientUserId: 1, dedupeKey: 1 },
  {
    unique: true,
    partialFilterExpression: { dedupeKey: { $type: 'string' } },
  }
);

export const NotificationModel = mongoose.model<INotification>(
  'Notification',
  notificationSchema
);
