import mongoose from 'mongoose';
import { AuditLog } from '../models/auditLogModel.js';
import { escapeRegex } from '../utils/pagination.js';
import { listPaginated } from '../utils/mongooseUtils.js';

const SENSITIVE_KEY_PATTERN = /password|token|secret|authorization|cookie|hash|credential/i;

export function sanitizeAuditMetadata(value, depth = 0) {
  if (depth > 4 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeAuditMetadata(item, depth + 1));
  }
  if (typeof value === 'object') {
    if (value instanceof Date) return value.toISOString();
    const cleaned = {};
    for (const [key, val] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) continue;
      cleaned[key] = sanitizeAuditMetadata(val, depth + 1);
    }
    return cleaned;
  }
  return value;
}

export async function recordAuditLog({
  actor = null,
  actorRole,
  actorEmail,
  action,
  entityType,
  entityId = '',
  summary,
  metadata = {},
  req = null,
  status = 'success'
}) {
  // Skip unstubbed DB writes when unit tests run without a connected database
  const isDbConnected = mongoose.connection.readyState === 1;
  const isStubbed = AuditLog.create !== mongoose.Model.create;
  if (!isDbConnected && !isStubbed) {
    return null;
  }

  try {
    const resolvedActorId = actor?._id || actor?.id || (typeof actor === 'string' ? actor : null);
    const resolvedRole = actorRole || actor?.role || 'system';
    const resolvedEmail = actorEmail || actor?.email || '';
    const rawIp = req?.ip || req?.headers?.['x-forwarded-for'] || '';
    const ipAddress = Array.isArray(rawIp) ? rawIp[0] : String(rawIp).slice(0, 64);
    const userAgent = String(req?.headers?.['user-agent'] || '').slice(0, 256);

    return await AuditLog.create({
      actor: resolvedActorId || null,
      actorRole: resolvedRole,
      actorEmail: String(resolvedEmail).toLowerCase().slice(0, 160),
      action,
      entityType,
      entityId: entityId ? String(entityId).slice(0, 80) : '',
      summary: String(summary).slice(0, 400),
      metadata: sanitizeAuditMetadata(metadata),
      ipAddress,
      userAgent,
      status
    });
  } catch (error) {
    console.error('[AuditLog] Failed to record event:', error?.message || 'Unknown error');
    return null;
  }
}

export async function listAuditLogs(query = {}) {
  const filter = {};
  if (query.action) filter.action = query.action;
  if (query.entityType) filter.entityType = query.entityType;
  if (query.actorRole) filter.actorRole = query.actorRole;
  if (query.status) filter.status = query.status;

  if (query.fromDate || query.toDate) {
    filter.createdAt = {};
    if (query.fromDate) {
      const from = new Date(query.fromDate);
      if (!Number.isNaN(from.getTime())) filter.createdAt.$gte = from;
    }
    if (query.toDate) {
      const to = new Date(query.toDate);
      if (!Number.isNaN(to.getTime())) {
        to.setUTCHours(23, 59, 59, 999);
        filter.createdAt.$lte = to;
      }
    }
    if (Object.keys(filter.createdAt).length === 0) delete filter.createdAt;
  }

  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [
      { summary: regex },
      { action: regex },
      { entityType: regex },
      { entityId: regex },
      { actorEmail: regex }
    ];
  }

  return listPaginated(AuditLog, filter, query, {
    sort: { createdAt: -1 },
    populate: [{ path: 'actor', select: 'name email role isActive' }]
  });
}
