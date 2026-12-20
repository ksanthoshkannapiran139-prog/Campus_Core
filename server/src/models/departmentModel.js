import mongoose from 'mongoose';

const departmentSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 150 },
  code: { type: String, required: true, trim: true, uppercase: true, unique: true, maxlength: 20 },
  hod: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null },
  description: { type: String, trim: true, default: '', maxlength: 500 },
  isActive: { type: Boolean, default: true, index: true }
}, { timestamps: true, collection: 'departments' });

departmentSchema.index({ name: 1 });

export const Department = mongoose.model('Department', departmentSchema);
