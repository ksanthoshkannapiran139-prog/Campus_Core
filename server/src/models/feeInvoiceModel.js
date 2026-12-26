import mongoose from 'mongoose';

export const INVOICE_STATUSES = ['issued', 'overdue', 'waived', 'cancelled'];

const invoiceLineItemSchema = new mongoose.Schema(
  {
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeCategory', default: null },
    label: { type: String, required: true, trim: true, maxlength: 120 },
    amount: { type: Number, required: true, min: 0 }
  },
  { _id: false }
);

const waiverHistorySchema = new mongoose.Schema(
  {
    amount: { type: Number, required: true, min: 0.01 },
    reason: { type: String, required: true, trim: true, maxlength: 300 },
    grantedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    grantedByRole: { type: String, trim: true, default: '' },
    grantedAt: { type: Date, required: true, default: Date.now }
  },
  { _id: true }
);

const feeInvoiceSchema = new mongoose.Schema(
  {
    invoiceNumber: { type: String, required: true, trim: true, uppercase: true, unique: true, maxlength: 40 },
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true, index: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true, index: true },
    batch: { type: mongoose.Schema.Types.ObjectId, ref: 'Batch', required: true, index: true },
    feeStructure: { type: mongoose.Schema.Types.ObjectId, ref: 'FeeStructure', default: null, index: true },
    academicYear: { type: String, required: true, trim: true, maxlength: 20, index: true },
    semester: { type: Number, required: true, min: 1, max: 20 },
    lineItems: {
      type: [invoiceLineItemSchema],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0,
        message: 'At least one invoice line item is required'
      }
    },
    grossAmount: { type: Number, required: true, min: 0 },
    waiverAmount: { type: Number, required: true, min: 0, default: 0 },
    outstandingAmount: { type: Number, required: true, min: 0 },
    dueDate: { type: Date, required: true, index: true },
    status: { type: String, required: true, enum: INVOICE_STATUSES, default: 'issued', index: true },
    notes: { type: String, trim: true, default: '', maxlength: 400 },
    waivers: { type: [waiverHistorySchema], default: [] },
    issuedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, trim: true, default: '', maxlength: 300 }
  },
  {
    timestamps: true,
    collection: 'feeInvoices'
  }
);

feeInvoiceSchema.index({ student: 1, status: 1, dueDate: 1 });

export const FeeInvoice = mongoose.model('FeeInvoice', feeInvoiceSchema);
