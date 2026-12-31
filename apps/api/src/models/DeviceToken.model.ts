import { DEVICE_PLATFORMS, type DevicePlatform } from '@chgps/shared';
import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface IDeviceToken extends Document {
  userId: Types.ObjectId;
  expoPushToken: string;
  platform: DevicePlatform;
  deviceName: string;
  isActive: boolean;
  lastSeenAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const deviceTokenSchema = new Schema<IDeviceToken>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    expoPushToken: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 256,
    },
    platform: {
      type: String,
      enum: DEVICE_PLATFORMS,
      default: 'android',
      required: true,
    },
    deviceName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    lastSeenAt: {
      type: Date,
      default: () => new Date(),
    },
  },
  {
    timestamps: true,
    strict: true,
  },
);

deviceTokenSchema.index({ userId: 1, isActive: 1 });
deviceTokenSchema.index({ isActive: 1, lastSeenAt: 1 });

export const DeviceTokenModel: Model<IDeviceToken> =
  mongoose.models.DeviceToken ?? mongoose.model<IDeviceToken>('DeviceToken', deviceTokenSchema);
