import { asyncHandler } from '../utils/asyncHandler.js';
import {
  deleteDocument,
  downloadDocument,
  getDocumentById,
  listDocuments,
  uploadDocument
} from '../services/fileService.js';

function buildContentDisposition(filename) {
  const asciiSafe = String(filename || 'document').replace(/["\\\r\n;]/g, '_');
  const encoded = encodeURIComponent(String(filename || 'document'));
  return `attachment; filename="${asciiSafe}"; filename*=UTF-8''${encoded}`;
}

export const fileController = {
  list: asyncHandler(async (req, res) => {
    const result = await listDocuments(req.validated?.query || req.query, req.user);
    res.status(200).json({
      success: true,
      message: 'Documents retrieved',
      data: { files: result.items },
      meta: result.meta
    });
  }),

  getById: asyncHandler(async (req, res) => {
    const file = await getDocumentById(req.validated.params.id, req.user);
    res.status(200).json({
      success: true,
      message: 'Document retrieved',
      data: { file }
    });
  }),

  upload: asyncHandler(async (req, res) => {
    const file = await uploadDocument(
      { body: req.validated.body, file: req.file },
      req.user,
      req
    );
    res.status(201).json({
      success: true,
      message: 'Document uploaded successfully',
      data: { file }
    });
  }),

  download: asyncHandler(async (req, res) => {
    const { stream, originalName, mimeType, sizeBytes } = await downloadDocument(
      req.validated.params.id,
      req.user
    );

    res.setHeader('Content-Type', mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', buildContentDisposition(originalName));
    if (sizeBytes) {
      res.setHeader('Content-Length', String(sizeBytes));
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');

    stream.on('error', (err) => {
      if (!res.headersSent) {
        res.status(500).json({
          success: false,
          message: 'Error reading document stream',
          code: 'STREAM_ERROR'
        });
      } else {
        res.destroy(err);
      }
    });
    stream.pipe(res);
  }),

  remove: asyncHandler(async (req, res) => {
    const outcome = await deleteDocument(req.validated.params.id, req.user, req);
    res.status(200).json({
      success: true,
      message: 'Document deleted successfully',
      data: outcome
    });
  })
};
