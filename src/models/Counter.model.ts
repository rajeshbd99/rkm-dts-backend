import mongoose, { ClientSession, Document, Schema, Types } from 'mongoose';

export interface ICounter extends Document {
  orgId: Types.ObjectId;
  key: string;
  seq: number;
}

const counterSchema = new Schema<ICounter>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    key: {
      type: String,
      required: true,
      trim: true,
    },
    seq: {
      type: Number,
      default: 0,
      required: true,
    },
  },
  {
    collection: 'counters',
  }
);

counterSchema.index({ orgId: 1, key: 1 }, { unique: true });

export const CounterModel = mongoose.model<ICounter>('Counter', counterSchema);

export async function nextOrgSequence(
  orgId: Types.ObjectId,
  key: string,
  session?: ClientSession
): Promise<number> {
  const doc = await CounterModel.findOneAndUpdate(
    { orgId, key },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, session }
  ).exec();
  return doc.seq;
}
