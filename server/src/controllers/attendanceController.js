import {
  createAttendance,
  getAttendanceSummary,
  listAttendance,
  setAttendanceLock,
  updateAttendance
} from '../services/attendanceService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const attendanceController = {
  list: asyncHandler(async (req, res) => {
    const result = await listAttendance(req.validated.query, req.user);
    res.status(200).json({
      success: true,
      message: 'Attendance sessions retrieved',
      data: { attendance: result.items },
      meta: result.meta
    });
  }),

  summary: asyncHandler(async (req, res) => {
    const summary = await getAttendanceSummary(req.validated.query, req.user);
    res.status(200).json({
      success: true,
      message: 'Attendance summary retrieved',
      data: summary
    });
  }),

  create: asyncHandler(async (req, res) => {
    const attendance = await createAttendance(req.validated.body, req.user);
    res.status(201).json({
      success: true,
      message: 'Attendance marked successfully',
      data: { attendance }
    });
  }),

  update: asyncHandler(async (req, res) => {
    const attendance = await updateAttendance(req.validated.params.id, req.validated.body, req.user);
    res.status(200).json({
      success: true,
      message: 'Attendance updated successfully',
      data: { attendance }
    });
  }),

  lock: asyncHandler(async (req, res) => {
    const attendance = await setAttendanceLock(
      req.validated.params.id,
      req.validated.body.isLocked,
      req.user
    );
    res.status(200).json({
      success: true,
      message: req.validated.body.isLocked ? 'Attendance locked' : 'Attendance unlocked',
      data: { attendance }
    });
  })
};
