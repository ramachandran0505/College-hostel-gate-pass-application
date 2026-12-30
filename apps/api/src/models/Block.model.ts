import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface IBlock extends Document {
  hostelId: Types.ObjectId;
  name: string;
  code: string;
  floors: number;
  isActive: boolean;
  deactivatedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const blockSchema = new Schema<IBlock>(
  {
    hostelId: {
      type: Schema.Types.ObjectId,
      ref: 'Hostel',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 60,
    },
    code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      minlength: 1,
      maxlength: 16,
    },
    floors: {
      type: Number,
      required: true,
      min: 1,
      max: 30,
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

blockSchema.index({ hostelId: 1, code: 1 }, { unique: true });
blockSchema.index({ hostelId: 1, isActive: 1 });

export const BlockModel: Model<IBlock> =
  mongoose.models.Block ?? mongoose.model<IBlock>('Block', blockSchema);
