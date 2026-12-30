import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface IStudentAllocation extends Document {
  studentId: Types.ObjectId;
  hostelId: Types.ObjectId;
  blockId: Types.ObjectId;
  roomId: Types.ObjectId;
  studentRollNumber: string;
  hostelCode: string;
  blockCode: string;
  roomNumber: string;
  isActive: boolean;
  allocatedAt: Date;
  releasedAt?: Date | null;
  allocatedBy: Types.ObjectId;
  releasedBy?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const studentAllocationSchema = new Schema<IStudentAllocation>(
  {
    studentId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    hostelId: {
      type: Schema.Types.ObjectId,
      ref: 'Hostel',
      required: true,
    },
    blockId: {
      type: Schema.Types.ObjectId,
      ref: 'Block',
      required: true,
    },
    roomId: {
      type: Schema.Types.ObjectId,
      ref: 'Room',
      required: true,
    },
    studentRollNumber: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    hostelCode: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    blockCode: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    roomNumber: {
      type: String,
      required: true,
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    allocatedAt: {
      type: Date,
      default: () => new Date(),
    },
    releasedAt: {
      type: Date,
      default: null,
    },
    allocatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    releasedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
    strict: true,
  },
);

studentAllocationSchema.index(
  { studentId: 1 },
  { unique: true, partialFilterExpression: { isActive: true } },
);
studentAllocationSchema.index({ hostelId: 1, isActive: 1 });
studentAllocationSchema.index({ roomId: 1, isActive: 1 });
studentAllocationSchema.index({ studentId: 1, allocatedAt: -1 });

export const StudentAllocationModel: Model<IStudentAllocation> =
  mongoose.models.StudentAllocation ??
  mongoose.model<IStudentAllocation>('StudentAllocation', studentAllocationSchema);
