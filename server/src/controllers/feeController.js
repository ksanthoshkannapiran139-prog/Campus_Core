import { asyncHandler } from '../utils/asyncHandler.js';
import {
  applyFeeWaiver,
  bulkCreateInvoices,
  cancelFeeInvoice,
  createFeeCategory,
  createFeeStructure,
  createSingleInvoice,
  getFeeSummary,
  getInvoiceById,
  getMyInvoices,
  listFeeCategories,
  listFeeStructures,
  listInvoices,
  syncOverdueInvoices,
  updateFeeCategory,
  updateFeeStructure
} from '../services/feeService.js';

export const feeController = {
  listCategories: asyncHandler(async (req, res) => {
    const categories = await listFeeCategories(req.validated?.query || req.query);
    res.status(200).json({
      success: true,
      message: 'Fee categories retrieved',
      data: { categories }
    });
  }),

  createCategory: asyncHandler(async (req, res) => {
    const category = await createFeeCategory(req.validated.body, req.user, req);
    res.status(201).json({
      success: true,
      message: 'Fee category created',
      data: { category }
    });
  }),

  updateCategory: asyncHandler(async (req, res) => {
    const category = await updateFeeCategory(
      req.validated.params.id,
      req.validated.body,
      req.user,
      req
    );
    res.status(200).json({
      success: true,
      message: 'Fee category updated',
      data: { category }
    });
  }),

  listStructures: asyncHandler(async (req, res) => {
    const result = await listFeeStructures(req.validated?.query || req.query);
    res.status(200).json({
      success: true,
      message: 'Fee structures retrieved',
      data: { structures: result.items },
      meta: result.meta
    });
  }),

  createStructure: asyncHandler(async (req, res) => {
    const structure = await createFeeStructure(req.validated.body, req.user, req);
    res.status(201).json({
      success: true,
      message: 'Fee structure created',
      data: { structure }
    });
  }),

  updateStructure: asyncHandler(async (req, res) => {
    const structure = await updateFeeStructure(
      req.validated.params.id,
      req.validated.body,
      req.user,
      req
    );
    res.status(200).json({
      success: true,
      message: 'Fee structure updated',
      data: { structure }
    });
  }),

  listInvoices: asyncHandler(async (req, res) => {
    const result = await listInvoices(req.validated?.query || req.query, req.user);
    res.status(200).json({
      success: true,
      message: 'Fee invoices retrieved',
      data: { invoices: result.items },
      meta: result.meta
    });
  }),

  listMyInvoices: asyncHandler(async (req, res) => {
    const result = await getMyInvoices(req.validated?.query || req.query, req.user);
    res.status(200).json({
      success: true,
      message: 'Student fee invoices retrieved',
      data: { invoices: result.items },
      meta: result.meta
    });
  }),

  getInvoice: asyncHandler(async (req, res) => {
    const invoice = await getInvoiceById(req.validated.params.id, req.user);
    res.status(200).json({
      success: true,
      message: 'Fee invoice retrieved',
      data: { invoice }
    });
  }),

  createInvoice: asyncHandler(async (req, res) => {
    const invoice = await createSingleInvoice(req.validated.body, req.user, req);
    res.status(201).json({
      success: true,
      message: 'Fee invoice created',
      data: { invoice }
    });
  }),

  bulkCreateInvoices: asyncHandler(async (req, res) => {
    const outcome = await bulkCreateInvoices(req.validated.body, req.user, req);
    res.status(201).json({
      success: true,
      message: `Created ${outcome.createdCount} invoice(s)`,
      data: outcome
    });
  }),

  applyWaiver: asyncHandler(async (req, res) => {
    const invoice = await applyFeeWaiver(
      req.validated.params.id,
      req.validated.body,
      req.user,
      req
    );
    res.status(200).json({
      success: true,
      message: 'Fee waiver applied',
      data: { invoice }
    });
  }),

  cancelInvoice: asyncHandler(async (req, res) => {
    const invoice = await cancelFeeInvoice(
      req.validated.params.id,
      req.validated.body,
      req.user,
      req
    );
    res.status(200).json({
      success: true,
      message: 'Fee invoice cancelled',
      data: { invoice }
    });
  }),

  syncOverdue: asyncHandler(async (req, res) => {
    const outcome = await syncOverdueInvoices(req.user, req);
    res.status(200).json({
      success: true,
      message: 'Overdue invoice statuses synchronized',
      data: outcome
    });
  }),

  getSummary: asyncHandler(async (req, res) => {
    const summary = await getFeeSummary(req.validated?.query || req.query, req.user);
    res.status(200).json({
      success: true,
      message: 'Financial dues summary retrieved',
      data: { summary }
    });
  })
};
