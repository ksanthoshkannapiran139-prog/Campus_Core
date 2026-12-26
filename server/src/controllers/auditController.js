import { asyncHandler } from '../utils/asyncHandler.js';
import { listAuditLogs } from '../services/auditService.js';

export const getAuditLogs = asyncHandler(async (req, res) => {
  const result = await listAuditLogs(req.validated?.query || req.query);
  res.status(200).json({
    success: true,
    message: 'Audit logs retrieved',
    data: { auditLogs: result.items },
    meta: result.meta
  });
});
