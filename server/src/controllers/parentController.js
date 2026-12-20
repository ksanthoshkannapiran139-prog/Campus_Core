import {
  addParentMapping,
  createParent,
  getMyVerifiedStudents,
  getParentById,
  listParents,
  updateParent,
  verifyParentMapping
} from '../services/parentService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const parentController = {
  list: asyncHandler(async (req, res) => {
    const result = await listParents(req.validated.query, req.user);
    res.status(200).json({
      success: true,
      message: 'Parents retrieved',
      data: { parents: result.items },
      meta: result.meta
    });
  }),

  getMyStudents: asyncHandler(async (req, res) => {
    const students = await getMyVerifiedStudents(req.user);
    res.status(200).json({
      success: true,
      message: 'Verified linked students retrieved',
      data: { students }
    });
  }),

  getById: asyncHandler(async (req, res) => {
    const parent = await getParentById(req.validated.params.id, req.user);
    res.status(200).json({
      success: true,
      message: 'Parent retrieved',
      data: { parent }
    });
  }),

  create: asyncHandler(async (req, res) => {
    const parent = await createParent(req.validated.body);
    res.status(201).json({
      success: true,
      message: 'Parent created',
      data: { parent }
    });
  }),

  update: asyncHandler(async (req, res) => {
    const parent = await updateParent(req.validated.params.id, req.validated.body);
    res.status(200).json({
      success: true,
      message: 'Parent updated',
      data: { parent }
    });
  }),

  addMapping: asyncHandler(async (req, res) => {
    const parent = await addParentMapping(req.validated.params.id, req.validated.body);
    res.status(201).json({
      success: true,
      message: 'Parent-student mapping added',
      data: { parent }
    });
  }),

  verifyMapping: asyncHandler(async (req, res) => {
    const parent = await verifyParentMapping(
      req.validated.params.id,
      req.validated.params.mappingId,
      req.validated.body,
      req.user
    );
    res.status(200).json({
      success: true,
      message: 'Parent-student mapping verification updated',
      data: { parent }
    });
  })
};
