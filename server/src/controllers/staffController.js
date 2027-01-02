import {
  attachStaffProfile,
  createStaff,
  exportStaffCsv,
  getMyStaffProfile,
  getStaffById,
  importStaffCsv,
  listStaff,
  updateStaff
} from '../services/staffService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const staffController = {
  list: asyncHandler(async (req, res) => {
    const result = await listStaff(req.validated.query, req.user);
    res.status(200).json({
      success: true,
      message: 'Staff retrieved',
      data: { staff: result.items },
      meta: result.meta
    });
  }),

  getMe: asyncHandler(async (req, res) => {
    const staff = await getMyStaffProfile(req.user);
    res.status(200).json({
      success: true,
      message: 'Staff profile retrieved',
      data: { staff }
    });
  }),

  getById: asyncHandler(async (req, res) => {
    const staff = await getStaffById(req.validated.params.id, req.user);
    res.status(200).json({
      success: true,
      message: 'Staff member retrieved',
      data: { staff }
    });
  }),

  create: asyncHandler(async (req, res) => {
    const staff = await createStaff(req.validated.body);
    res.status(201).json({
      success: true,
      message: 'Staff member created',
      data: { staff }
    });
  }),

  attach: asyncHandler(async (req, res) => {
    const staff = await attachStaffProfile(req.validated.body, req.user, req);
    res.status(201).json({
      success: true,
      message: 'Staff profile attached to existing user',
      data: { staff }
    });
  }),

  update: asyncHandler(async (req, res) => {
    const staff = await updateStaff(req.validated.params.id, req.validated.body, req.user);
    res.status(200).json({
      success: true,
      message: 'Staff member updated',
      data: { staff }
    });
  }),

  exportCsv: asyncHandler(async (req, res) => {
    const csv = await exportStaffCsv(req.validated.query, req.user);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="staff.csv"');
    res.status(200).send(csv);
  }),

  importCsv: asyncHandler(async (req, res) => {
    const summary = await importStaffCsv(req.validated.body.csv);
    res.status(200).json({
      success: true,
      message: 'Staff CSV import processed',
      data: summary
    });
  })
};
