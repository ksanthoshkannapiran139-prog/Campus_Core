import mongoose from 'mongoose';

const auditLogSchema = new mongoose.Schema(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    actorRole: { type: String, trim: true, default: 'system', index: true },
    actorEmail: { type: String, trim: true, lowercase: true, default: '' },
    action: { type: String, required: true, trim: true, maxlength: 80, index: true },
    entityType: { type: String, required: true, trim: true, maxlength: 60, index: true },
    entityId: { type: String, trim: true, default: '', maxlength: 80 },
    summary: { type: String, required: true, trim: true, maxlength: 400 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    ipAddress: { type: String, trim: true, default: '', maxlength: 64 },
    userAgent: { type: String, trim: true, default: '', maxlength: 256 },
    status: { type: String, enum: ['success', 'failure'], default: 'success', index: true }
  },
  {
    timestamps: true,
    collection: 'auditLogs'
  }
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ actor: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ entityType: 1, createdAt: -1 });

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
