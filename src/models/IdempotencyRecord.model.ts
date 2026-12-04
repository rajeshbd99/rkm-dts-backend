import mongoose, { Document, Schema, Types } from 'mongoose';

export interface IIdempotencyRecord extends Document {
  orgId: Types.ObjectId;
  scope: string;
  idempotencyKey: string;
  requestHash: string;
  responseBody: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const idempotencyRecordSchema = new Schema<IIdempotencyRecord>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    scope: {
      type: String,
      required: true,
      trim: true,
      maxlength: 64,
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
    responseBody: {
      type: Schema.Types.Mixed,
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'idempotency_records',
  }
);

idempotencyRecordSchema.index(
  { orgId: 1, scope: 1, idempotencyKey: 1 },
  { unique: true }
);

export const IdempotencyRecordModel = mongoose.model<IIdempotencyRecord>(
  'IdempotencyRecord',
  idempotencyRecordSchema
);
