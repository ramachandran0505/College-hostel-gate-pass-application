import { AUDIT_ACTIONS, type AuditAction } from '@chgps/shared';
import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface IAuditLog extends Document {
  actorId?: Types.ObjectId | null;
  actorRole?: string | null;
  action: AuditAction;
  entityType: string;
  entityId: string;
  hostelId?: Types.ObjectId | null;
  metadata: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    actorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    actorRole: {
      type: String,
      default: null,
    },
    action: {
      type: String,
      enum: AUDIT_ACTIONS,
      required: true,
    },
    entityType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    entityId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    hostelId: {
      type: Schema.Types.ObjectId,
      ref: 'Hostel',
      default: null,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
    ipAddress: {
      type: String,
      default: null,
      maxlength: 100,
    },
    userAgent: {
      type: String,
      default: null,
      maxlength: 300,
    },
    createdAt: {
      type: Date,
      default: () => new Date(),
      immutable: true,
    },
  },
  {
    timestamps: false,
    strict: true,
  },
);

async function blockAuditMutation(): Promise<void> {
  throw new Error('AuditLog is append-only and cannot be modified or deleted');
}

auditLogSchema.pre('updateOne', blockAuditMutation);
auditLogSchema.pre('updateMany', blockAuditMutation);
auditLogSchema.pre('findOneAndUpdate', blockAuditMutation);
auditLogSchema.pre('deleteOne', blockAuditMutation);
auditLogSchema.pre('deleteMany', blockAuditMutation);
auditLogSchema.pre('findOneAndDelete', blockAuditMutation);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ hostelId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ entityType: 1, entityId: 1 });

export const AuditLogModel: Model<IAuditLog> =
  mongoose.models.AuditLog ?? mongoose.model<IAuditLog>('AuditLog', auditLogSchema);
