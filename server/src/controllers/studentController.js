import {
  attachStudentProfile,
  confirmStudentExcelImport,
  createStudent,
  exportStudentsCsv,
  generateStudentImportTemplate,
  getMyStudentProfile,
  getStudentById,
  importStudentsCsv,
  listStudents,
  previewStudentExcelImport,
  updateStudent
} from '../services/studentService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const studentController = {
  list: asyncHandler(async (req, res) => {
    const result = await listStudents(req.validated.query, req.user);
    res.status(200).json({
      success: true,
      message: 'Students retrieved',
      data: { students: result.items },
      meta: result.meta
    });
  }),

  getMe: asyncHandler(async (req, res) => {
    const student = await getMyStudentProfile(req.user);
    res.status(200).json({
      success: true,
      message: 'Student profile retrieved',
      data: { student }
    });
  }),

  getById: asyncHandler(async (req, res) => {
    const student = await getStudentById(req.validated.params.id, req.user);
    res.status(200).json({
      success: true,
      message: 'Student retrieved',
      data: { student }
    });
  }),

  create: asyncHandler(async (req, res) => {
    const student = await createStudent(req.validated.body);
    res.status(201).json({
      success: true,
      message: 'Student created',
      data: { student }
    });
  }),

  attach: asyncHandler(async (req, res) => {
    const student = await attachStudentProfile(req.validated.body, req.user, req);
    res.status(201).json({
      success: true,
      message: 'Student profile attached to existing user',
      data: { student }
    });
  }),

  update: asyncHandler(async (req, res) => {
    const student = await updateStudent(req.validated.params.id, req.validated.body, req.user);
    res.status(200).json({
      success: true,
      message: 'Student updated',
      data: { student }
    });
  }),

  exportCsv: asyncHandler(async (req, res) => {
    const csv = await exportStudentsCsv(req.validated.query, req.user);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="students.csv"');
    res.status(200).send(csv);
  }),

  importCsv: asyncHandler(async (req, res) => {
    const summary = await importStudentsCsv(req.validated.body.csv);
    res.status(200).json({
      success: true,
      message: 'Students CSV import processed',
      data: summary
    });
  }),

  downloadImportTemplate: asyncHandler(async (req, res) => {
    const buffer = await generateStudentImportTemplate();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', 'attachment; filename="student-import-template.xlsx"');
    res.status(200).send(buffer);
  }),

  previewExcelImport: asyncHandler(async (req, res) => {
    const preview = await previewStudentExcelImport(req.file?.buffer);
    res.status(200).json({
      success: true,
      message: 'Student Excel import preview generated',
      data: preview
    });
  }),

  confirmExcelImport: asyncHandler(async (req, res) => {
    const summary = await confirmStudentExcelImport(req.file?.buffer, req.user, req);
    res.status(200).json({
      success: true,
      message: 'Students Excel import completed',
      data: summary
    });
  })
};
