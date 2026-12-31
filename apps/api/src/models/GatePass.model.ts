import {
  PASS_STATUSES,
  PASS_TYPES,
  VERIFICATION_METHODS,
  type PassStatus,
  type PassType,
  type VerificationMethod,
} from '@chgps/shared';
import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface IGatePassQrState {
  exitJti?: string | null;
  entryJti?: string | null;
  issuedAt?: Date | null;
  exitConsumedAt?: Date | null;
  entryConsumedAt?: Date | null;
  exitIdempotencyKey?: string | null;
  entryIdempotencyKey?: string | null;
  revokedAt?: Date | null;
}

export interface IGatePass extends Document {
  passCode: string;
  studentId: Types.ObjectId;
  studentName: string;
  studentRollNumber: string;
  hostelId: Types.ObjectId;
  hostelCode: string;
  hostelName: string;
  blockId: Types.ObjectId;
  blockCode: string;
  roomId: Types.ObjectId;
  roomNumber: string;
  passType: PassType;
  priority: 'NORMAL' | 'URGENT';
  status: PassStatus;
  destination: string;
  reason: string;
  plannedOutAt: Date;
  plannedReturnAt: Date;
  exitWindowEnd?: Date | null;
  overdueAt?: Date | null;
  reviewedBy?: Types.ObjectId | null;
  reviewedAt?: Date | null;
  reviewNote?: string | null;
  extensionNote?: string | null;
  extendedBy?: Types.ObjectId | null;
  cancelledAt?: Date | null;
  cancellationNote?: string | null;
  qr: IGatePassQrState;
  actualOutAt?: Date | null;
  exitGuardId?: Types.ObjectId | null;
  exitGate?: string | null;
  exitVerificationMethod?: VerificationMethod | null;
  actualInAt?: Date | null;
  entryGuardId?: Types.ObjectId | null;
  entryGate?: string | null;
  entryVerificationMethod?: VerificationMethod | null;
  isLateReturn: boolean;
  lateByMinutes: number;
  markedOverdueAt?: Date | null;
  expiredAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const qrStateSchema = new Schema<IGatePassQrState>(
  {
    exitJti: { type: String, default: null },
    entryJti: { type: String, default: null },
    issuedAt: { type: Date, default: null },
    exitConsumedAt: { type: Date, default: null },
    entryConsumedAt: { type: Date, default: null },
    exitIdempotencyKey: { type: String, default: null },
    entryIdempotencyKey: { type: String, default: null },
    revokedAt: { type: Date, default: null },
  },
  { _id: false },
);

const gatePassSchema = new Schema<IGatePass>(
  {
    passCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    studentId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    studentName: { type: String, required: true, trim: true },
    studentRollNumber: { type: String, required: true, uppercase: true, trim: true },
    hostelId: { type: Schema.Types.ObjectId, ref: 'Hostel', required: true },
    hostelCode: { type: String, required: true, uppercase: true, trim: true },
    hostelName: { type: String, required: true, trim: true },
    blockId: { type: Schema.Types.ObjectId, ref: 'Block', required: true },
    blockCode: { type: String, required: true, uppercase: true, trim: true },
    roomId: { type: Schema.Types.ObjectId, ref: 'Room', required: true },
    roomNumber: { type: String, required: true, trim: true },
    passType: {
      type: String,
      enum: PASS_TYPES,
      required: true,
    },
    priority: {
      type: String,
      enum: ['NORMAL', 'URGENT'],
      default: 'NORMAL',
    },
    status: {
      type: String,
      enum: PASS_STATUSES,
      default: 'PENDING',
      required: true,
    },
    destination: { type: String, required: true, trim: true, minlength: 3, maxlength: 200 },
    reason: { type: String, required: true, trim: true, minlength: 5, maxlength: 500 },
    plannedOutAt: { type: Date, required: true },
    plannedReturnAt: { type: Date, required: true },
    exitWindowEnd: { type: Date, default: null },
    overdueAt: { type: Date, default: null },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, default: null, maxlength: 300 },
    extensionNote: { type: String, default: null, maxlength: 300 },
    extendedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    cancelledAt: { type: Date, default: null },
    cancellationNote: { type: String, default: null, maxlength: 300 },
    qr: { type: qrStateSchema, default: () => ({}) },
    actualOutAt: { type: Date, default: null },
    exitGuardId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    exitGate: { type: String, default: null },
    exitVerificationMethod: {
      type: String,
      enum: [...VERIFICATION_METHODS, null],
      default: null,
    },
    actualInAt: { type: Date, default: null },
    entryGuardId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    entryGate: { type: String, default: null },
    entryVerificationMethod: {
      type: String,
      enum: [...VERIFICATION_METHODS, null],
      default: null,
    },
    isLateReturn: { type: Boolean, default: false },
    lateByMinutes: { type: Number, default: 0, min: 0 },
    markedOverdueAt: { type: Date, default: null },
    expiredAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    strict: true,
  },
);

gatePassSchema.index({ studentId: 1, status: 1, createdAt: -1 });
gatePassSchema.index({ hostelId: 1, status: 1, passType: 1, createdAt: 1 });
gatePassSchema.index({ status: 1, exitWindowEnd: 1 });
gatePassSchema.index({ status: 1, overdueAt: 1 });
gatePassSchema.index({ actualOutAt: -1 });
gatePassSchema.index({ actualInAt: -1 });

export const GatePassModel: Model<IGatePass> =
  mongoose.models.GatePass ?? mongoose.model<IGatePass>('GatePass', gatePassSchema);
