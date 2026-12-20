import {
  createTimetableEntry,
  deleteTimetableEntry,
  getMyTimetable,
  listTimetables,
  updateTimetableEntry
} from '../services/timetableService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const timetableController = {
  list: asyncHandler(async (req, res) => {
    const result = await listTimetables(req.validated.query, req.user);
    res.status(200).json({
      success: true,
      message: 'Timetables retrieved',
      data: { timetables: result.items },
      meta: result.meta
    });
  }),

  getMy: asyncHandler(async (req, res) => {
    const result = await getMyTimetable(req.validated.query, req.user);
    res.status(200).json({
      success: true,
      message: 'Personal timetable retrieved',
      data: { timetables: result.items },
      meta: result.meta
    });
  }),

  create: asyncHandler(async (req, res) => {
    const timetable = await createTimetableEntry(req.validated.body, req.user);
    res.status(201).json({
      success: true,
      message: 'Timetable entry created',
      data: { timetable }
    });
  }),

  update: asyncHandler(async (req, res) => {
    const timetable = await updateTimetableEntry(req.validated.params.id, req.validated.body, req.user);
    res.status(200).json({
      success: true,
      message: 'Timetable entry updated',
      data: { timetable }
    });
  }),

  remove: asyncHandler(async (req, res) => {
    await deleteTimetableEntry(req.validated.params.id, req.user);
    res.status(200).json({
      success: true,
      message: 'Timetable entry deleted',
      data: null
    });
  })
};
