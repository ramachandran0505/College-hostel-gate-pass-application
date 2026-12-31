import mongoose, { Schema, type Document, type Model } from 'mongoose';

export interface ISchedulerLock extends Document {
  lockKey: string;
  ownerId: string;
  lockedUntil: Date;
  lastRunAt: Date;
}

const schedulerLockSchema = new Schema<ISchedulerLock>(
  {
    lockKey: {
      type: String,
      required: true,
      unique: true,
    },
    ownerId: {
      type: String,
      required: true,
    },
    lockedUntil: {
      type: Date,
      required: true,
    },
    lastRunAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: false,
    strict: true,
  },
);

export const SchedulerLockModel: Model<ISchedulerLock> =
  mongoose.models.SchedulerLock ??
  mongoose.model<ISchedulerLock>('SchedulerLock', schedulerLockSchema);
