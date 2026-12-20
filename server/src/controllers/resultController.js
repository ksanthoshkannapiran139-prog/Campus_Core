import {
  confirmMarksImport,
  enterMarksManual,
  generateMarksTemplate,
  getMyResults,
  listResults,
  previewMarksImport,
  publishExamResults
} from '../services/resultService.js';
import { AppError } from '../utils/appError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const resultController = {
  list: asyncHandler(async (req, res) => {
    const result = await listResults(req.validated.query, req.user);
    res.status(200).json({
      success: true,
      message: 'Results retrieved',
      data: { results: result.items },
      meta: result.meta
    });
  }),

  getMe: asyncHandler(async (req, res) => {
    const result = await getMyResults(req.validated.query, req.user);
    res.status(200).json({
      success: true,
      message: 'Published results retrieved',
      data: { results: result.items },
      meta: result.meta
    });
  }),

  enterMarks: asyncHandler(async (req, res) => {
    const outcome = await enterMarksManual(req.validated.body, req.user);
    res.status(200).json({
      success: true,
      message: 'Marks saved',
      data: outcome
    });
  }),

  downloadTemplate: asyncHandler(async (req, res) => {
    const buffer = await generateMarksTemplate(req.validated.query, req.user);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="marks-template-${req.validated.query.assessmentType}.xlsx"`
    );
    res.status(200).send(buffer);
  }),

  previewImport: asyncHandler(async (req, res) => {
    if (!req.file?.buffer) {
      throw new AppError('Excel file is required', 400, 'VALIDATION_ERROR');
    }
    const preview = await previewMarksImport({
      fileBuffer: req.file.buffer,
      payload: req.validated.body,
      user: req.user
    });
    res.status(200).json({
      success: true,
      message: 'Excel import preview generated',
      data: preview
    });
  }),

  confirmImport: asyncHandler(async (req, res) => {
    if (!req.file?.buffer) {
      throw new AppError('Excel file is required', 400, 'VALIDATION_ERROR');
    }
    const summary = await confirmMarksImport({
      fileBuffer: req.file.buffer,
      fileName: req.file.originalname,
      payload: req.validated.body,
      user: req.user
    });
    res.status(200).json({
      success: true,
      message: 'Excel marks import processed',
      data: summary
    });
  }),

  publish: asyncHandler(async (req, res) => {
    const outcome = await publishExamResults(req.validated.params.examId, req.user);
    res.status(200).json({
      success: true,
      message: 'Examination results published',
      data: outcome
    });
  })
};
