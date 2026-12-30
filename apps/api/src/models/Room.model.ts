import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface IRoom extends Document {
  hostelId: Types.ObjectId;
  blockId: Types.ObjectId;
  roomNumber: string;
  floor: number;
  capacity: number;
  currentOccupancy: number;
  isActive: boolean;
  deactivatedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const roomSchema = new Schema<IRoom>(
  {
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
    roomNumber: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 20,
    },
    floor: {
      type: Number,
      required: true,
      min: 0,
      max: 30,
    },
    capacity: {
      type: Number,
      required: true,
      min: 1,
      max: 20,
    },
    currentOccupancy: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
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

roomSchema.pre('validate', async function () {
  if (this.currentOccupancy > this.capacity) {
    throw new Error('Room currentOccupancy cannot exceed capacity');
  }
});

roomSchema.index({ blockId: 1, roomNumber: 1 }, { unique: true });
roomSchema.index({ hostelId: 1, isActive: 1 });

export const RoomModel: Model<IRoom> =
  mongoose.models.Room ?? mongoose.model<IRoom>('Room', roomSchema);
