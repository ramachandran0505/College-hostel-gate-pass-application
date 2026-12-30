import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export type RefreshTokenRevokeReason =
  'ROTATED' | 'LOGOUT' | 'LOGOUT_ALL' | 'PASSWORD_CHANGED' | 'USER_DEACTIVATED' | 'REUSE_DETECTED';

export interface IRefreshToken extends Document {
  userId: Types.ObjectId;
  tokenHash: string;
  familyId: string;
  deviceId: string;
  expiresAt: Date;
  revokedAt?: Date | null;
  revokedReason?: RefreshTokenRevokeReason | null;
  replacedByTokenHash?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const refreshTokenSchema = new Schema<IRefreshToken>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    tokenHash: {
      type: String,
      required: true,
      select: false,
    },
    familyId: {
      type: String,
      required: true,
      index: true,
    },
    deviceId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedReason: {
      type: String,
      enum: [
        'ROTATED',
        'LOGOUT',
        'LOGOUT_ALL',
        'PASSWORD_CHANGED',
        'USER_DEACTIVATED',
        'REUSE_DETECTED',
      ],
      default: null,
    },
    replacedByTokenHash: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
    strict: true,
  },
);

refreshTokenSchema.index({ tokenHash: 1 }, { unique: true });
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
refreshTokenSchema.index({ userId: 1, familyId: 1, revokedAt: 1 });

export const RefreshTokenModel: Model<IRefreshToken> =
  mongoose.models.RefreshToken ?? mongoose.model<IRefreshToken>('RefreshToken', refreshTokenSchema);
