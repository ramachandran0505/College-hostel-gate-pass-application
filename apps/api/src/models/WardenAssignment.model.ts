import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface IWardenAssignment extends Document {
  wardenId: Types.ObjectId;
  hostelId: Types.ObjectId;
  hostelCode: string;
  isPrimary: boolean;
  isActive: boolean;
  assignedAt: Date;
  releasedAt?: Date | null;
  assignedBy: Types.ObjectId;
  releasedBy?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const wardenAssignmentSchema = new Schema<IWardenAssignment>(
  {
    wardenId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    hostelId: {
      type: Schema.Types.ObjectId,
      ref: 'Hostel',
      required: true,
    },
    hostelCode: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    isPrimary: {
      type: Boolean,
      default: false,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    assignedAt: {
      type: Date,
      default: () => new Date(),
    },
    releasedAt: {
      type: Date,
      default: null,
    },
    assignedBy: {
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

wardenAssignmentSchema.index(
  { wardenId: 1, hostelId: 1 },
  { unique: true, partialFilterExpression: { isActive: true } },
);
wardenAssignmentSchema.index({ hostelId: 1, isActive: 1 });

export const WardenAssignmentModel: Model<IWardenAssignment> =
  mongoose.models.WardenAssignment ??
  mongoose.model<IWardenAssignment>('WardenAssignment', wardenAssignmentSchema);
