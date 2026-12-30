import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface IBlackoutDateRange {
  startDate: Date;
  endDate: Date;
  reason: string;
}

export interface IGatePassRule extends Document {
  hostelId: Types.ObjectId | null;
  curfewStartTime: string;
  curfewEndTime: string;
  maxOutingHours: number;
  maxLeaveDays: number;
  maxActivePassesPerStudent: number;
  exitGraceMinutes: number;
  returnGraceMinutes: number;
  allowStudentEmergencyBypassCurfew: boolean;
  blackoutDates: IBlackoutDateRange[];
  updatedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const blackoutDateSchema = new Schema<IBlackoutDateRange>(
  {
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    reason: { type: String, required: true, trim: true, minlength: 3, maxlength: 200 },
  },
  { _id: false },
);

const gatePassRuleSchema = new Schema<IGatePassRule>(
  {
    hostelId: {
      type: Schema.Types.ObjectId,
      ref: 'Hostel',
      default: null,
    },
    curfewStartTime: {
      type: String,
      required: true,
      default: '21:30',
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
    },
    curfewEndTime: {
      type: String,
      required: true,
      default: '05:30',
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
    },
    maxOutingHours: {
      type: Number,
      required: true,
      min: 1,
      max: 24,
      default: 12,
    },
    maxLeaveDays: {
      type: Number,
      required: true,
      min: 1,
      max: 90,
      default: 15,
    },
    maxActivePassesPerStudent: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
      default: 1,
    },
    exitGraceMinutes: {
      type: Number,
      required: true,
      min: 10,
      max: 720,
      default: 120,
    },
    returnGraceMinutes: {
      type: Number,
      required: true,
      min: 0,
      max: 240,
      default: 15,
    },
    allowStudentEmergencyBypassCurfew: {
      type: Boolean,
      default: true,
    },
    blackoutDates: {
      type: [blackoutDateSchema],
      default: [],
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
    strict: true,
  },
);

gatePassRuleSchema.index({ hostelId: 1 }, { unique: true });

export const GatePassRuleModel: Model<IGatePassRule> =
  mongoose.models.GatePassRule ?? mongoose.model<IGatePassRule>('GatePassRule', gatePassRuleSchema);
