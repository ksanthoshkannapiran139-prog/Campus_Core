import mongoose from 'mongoose';
import { AuditLog } from '../models/campusCoreModels.js';

export async function recordAuditLog({
  actor = null,
  actorRole = 'system',
  actorEmail = '',
  action,
  entityType,
  entityId = '',
  summary,
  metadata = {},
  status = 'success',
  req = null
}) {
  const isDbConnected = mongoose.connection.readyState === 1;
  const isStubbed = AuditLog.create !== mongoose.Model.create;
  if (!isDbConnected && !isStubbed) {
    return;
  }

  try {
    await AuditLog.create({
      actor: actor?._id || actor || null,
      actorRole: actor?.role || actorRole,
      actorEmail: actor?.email || actorEmail,
      action,
      entityType,
      entityId: entityId ? String(entityId) : '',
      summary: String(summary || action).slice(0, 400),
      metadata,
      ipAddress: req?.ip || '',
      userAgent: String(req?.headers?.['user-agent'] || '').slice(0, 256),
      status
    });
  } catch (error) {
    console.error('[CampusConnect Audit] Failed to persist audit log:', error?.message);
  }
}
