import { HOSTEL_GENDER_POLICIES, type HostelGenderPolicy } from '@chgps/shared';
import mongoose, { Schema, type Document, type Model } from 'mongoose';

export interface IHostel extends Document {
  name: string;
  code: string;
  genderPolicy: HostelGenderPolicy;
  gateCount: number;
  isActive: boolean;
  deactivatedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const hostelSchema = new Schema<IHostel>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      minlength: 2,
      maxlength: 16,
    },
    genderPolicy: {
      type: String,
      enum: HOSTEL_GENDER_POLICIES,
      required: true,
    },
    gateCount: {
      type: Number,
      required: true,
      min: 1,
      max: 20,
      default: 1,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    deactivatedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    strict: true,
  },
);

hostelSchema.index({ name: 1 }, { unique: true });
hostelSchema.index({ code: 1 }, { unique: true });
hostelSchema.index({ isActive: 1 });

export const HostelModel: Model<IHostel> =
  mongoose.models.Hostel ?? mongoose.model<IHostel>('Hostel', hostelSchema);
