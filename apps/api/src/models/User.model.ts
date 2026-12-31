import { USER_ROLES, USER_STATUSES, type UserRole, type UserStatus } from '@chgps/shared';
import mongoose, { Schema, type Document, type Model } from 'mongoose';

export interface IUser extends Document {
  role: UserRole;
  fullName: string;
  email: string;
  institutionalId: string;
  phone: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  department?: string;
  profilePhotoUrl?: string;
  passwordHash: string;
  mustChangePassword: boolean;
  status: UserStatus;
  tokenVersion: number;
  passCreationSeq?: number;
  lastLoginAt?: Date;
  deactivatedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    role: {
      type: String,
      enum: USER_ROLES,
      required: true,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 160,
    },
    institutionalId: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      maxlength: 40,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
    },
    emergencyContactName: {
      type: String,
      trim: true,
      maxlength: 100,
      required: function (this: IUser) {
        return this.role === 'STUDENT';
      },
    },
    emergencyContactPhone: {
      type: String,
      trim: true,
      required: function (this: IUser) {
        return this.role === 'STUDENT';
      },
    },
    department: {
      type: String,
      trim: true,
      maxlength: 80,
    },
    profilePhotoUrl: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    mustChangePassword: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: USER_STATUSES,
      default: 'ACTIVE',
    },
    tokenVersion: {
      type: Number,
      default: 0,
      min: 0,
    },
    passCreationSeq: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastLoginAt: {
      type: Date,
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

userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ institutionalId: 1 }, { unique: true });
userSchema.index({ role: 1, status: 1 });

export const UserModel: Model<IUser> =
  mongoose.models.User ?? mongoose.model<IUser>('User', userSchema);
