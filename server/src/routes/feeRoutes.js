import { Router } from 'express';
import { feeController } from '../controllers/feeController.js';
import { authenticate, authorize } from '../middleware/authMiddleware.js';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  applyWaiverSchema,
  bulkCreateInvoicesSchema,
  cancelInvoiceSchema,
  createFeeCategorySchema,
  createFeeStructureSchema,
  createInvoiceSchema,
  feeSummaryQuerySchema,
  idParamSchema,
  listFeeCategoriesSchema,
  listFeeStructuresSchema,
  listInvoicesSchema,
  updateFeeCategorySchema,
  updateFeeStructureSchema
} from '../validators/feeValidator.js';

const router = Router();

router.use(authenticate);

// Fee Categories
router.get('/categories', authorize('super_admin', 'admin'), validateRequest(listFeeCategoriesSchema), feeController.listCategories);
router.post('/categories', authorize('super_admin', 'admin'), validateRequest(createFeeCategorySchema), feeController.createCategory);
router.patch('/categories/:id', authorize('super_admin', 'admin'), validateRequest(updateFeeCategorySchema), feeController.updateCategory);

// Fee Structures
router.get('/structures', authorize('super_admin', 'admin'), validateRequest(listFeeStructuresSchema), feeController.listStructures);
router.post('/structures', authorize('super_admin', 'admin'), validateRequest(createFeeStructureSchema), feeController.createStructure);
router.patch('/structures/:id', authorize('super_admin', 'admin'), validateRequest(updateFeeStructureSchema), feeController.updateStructure);

// Financial Summary (Payment-Free: Dues, Waivers & Overdue only)
router.get('/summary', authorize('super_admin', 'admin', 'student', 'parent'), validateRequest(feeSummaryQuerySchema), feeController.getSummary);

// Invoices
router.get('/invoices/my', authorize('student', 'parent'), validateRequest(listInvoicesSchema), feeController.listMyInvoices);
router.get('/invoices', authorize('super_admin', 'admin', 'student', 'parent'), validateRequest(listInvoicesSchema), feeController.listInvoices);
router.get('/invoices/:id', authorize('super_admin', 'admin', 'student', 'parent'), validateRequest(idParamSchema), feeController.getInvoice);
router.post('/invoices', authorize('super_admin', 'admin'), validateRequest(createInvoiceSchema), feeController.createInvoice);
router.post('/invoices/bulk', authorize('super_admin', 'admin'), validateRequest(bulkCreateInvoicesSchema), feeController.bulkCreateInvoices);
router.post('/invoices/sync-overdue', authorize('super_admin', 'admin'), feeController.syncOverdue);
router.post('/invoices/:id/waivers', authorize('super_admin', 'admin'), validateRequest(applyWaiverSchema), feeController.applyWaiver);
router.patch('/invoices/:id/cancel', authorize('super_admin', 'admin'), validateRequest(cancelInvoiceSchema), feeController.cancelInvoice);

export default router;
