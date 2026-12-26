import mongoose from 'mongoose';

export const FILE_CATEGORIES = [
  'student_certificate',
  'student_identity',
  'academic_document',
  'staff_certificate',
  'staff_employment'
];

export const FILE_OWNER_TYPES = ['student', 'staff', 'department', 'institution'];
export const STORAGE_PROVIDERS = ['local', 's3', 'cloudinary'];

const fileSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, default: '', maxlength: 400 },
    category: { type: String, required: true, enum: FILE_CATEGORIES, index: true },
    ownerType: { type: String, required: true, enum: FILE_OWNER_TYPES, index: true },
    originalName: { type: String, required: true, trim: true, maxlength: 200 },
    mimeType: { type: String, required: true, trim: true, maxlength: 120 },
    extension: { type: String, required: true, trim: true, lowercase: true, maxlength: 16 },
    sizeBytes: { type: Number, required: true, min: 1 },
    sha256: { type: String, required: true, trim: true, maxlength: 64 },
    storageProvider: {
      type: String,
      required: true,
      enum: STORAGE_PROVIDERS,
      default: 'local'
    },
    storageKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 260,
      select: false
    },
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', default: null, index: true },
    staff: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff', default: null, index: true },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', default: null, index: true },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: {
      type: String,
      enum: ['active', 'pending_delete'],
      default: 'active',
      index: true
    },
    deleteAttemptedAt: { type: Date, default: null },
    deleteError: { type: String, trim: true, default: '', maxlength: 300 }
  },
  {
    timestamps: true,
    collection: 'files'
  }
);

fileSchema.index({ student: 1, category: 1, createdAt: -1 });
fileSchema.index({ staff: 1, category: 1, createdAt: -1 });
fileSchema.index({ department: 1, category: 1, createdAt: -1 });

export const FileRecord = mongoose.model('File', fileSchema);
