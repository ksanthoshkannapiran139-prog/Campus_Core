import crypto from 'crypto';
import path from 'path';
import zlib from 'zlib';
import multer from 'multer';
import { AppError } from './appError.js';

export function getMaxAttachmentBytes() {
  const parsed = Number(process.env.CC_MAX_ATTACHMENT_BYTES);
  if (Number.isFinite(parsed) && parsed > 0 && parsed <= 25 * 1024 * 1024) {
    return parsed;
  }
  return 10 * 1024 * 1024; // 10 MB default
}

const OOXML_MAX_ENTRIES = 250;
const OOXML_MAX_SINGLE_ENTRY_BYTES = 15 * 1024 * 1024;
const OOXML_MAX_TOTAL_UNCOMPRESSED_BYTES = 25 * 1024 * 1024;
const OOXML_MAX_COMPRESSION_RATIO = 100;

const ZIP_EOCD_SIGNATURE = 0x06054b50;
const ZIP_CD_SIGNATURE = 0x02014b50;
const ZIP_LFH_SIGNATURE = 0x04034b50;
const ZIP64_SENTINEL_32 = 0xffffffff;
const ZIP64_SENTINEL_16 = 0xffff;

const FORBIDDEN_ARCHIVE_ENTRY_REGEX = /(^|\/)(vbaProject\.bin|vbaData\.xml)$/i;
const FORBIDDEN_ARCHIVE_EXT_REGEX =
  /\.(bin|exe|dll|js|mjs|cjs|vbs|vbe|ps1|bat|cmd|sh|scr|msi|com|hta|jar)$/i;

function findZipEocdOffset(buffer) {
  const minOffset = Math.max(0, buffer.length - 22 - 65535);
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === ZIP_EOCD_SIGNATURE) {
      const commentLength = buffer.readUInt16LE(i + 20);
      if (i + 22 + commentLength === buffer.length) return i;
    }
  }
  return -1;
}

function readZipEntryBuffer(buffer, entry) {
  const off = entry.localHeaderOffset;
  if (off + 30 > buffer.length || buffer.readUInt32LE(off) !== ZIP_LFH_SIGNATURE) {
    throw new AppError('Malformed OOXML archive: invalid local file header', 400, 'INVALID_FILE_SIGNATURE');
  }
  const nameLen = buffer.readUInt16LE(off + 26);
  const extraLen = buffer.readUInt16LE(off + 28);
  const dataStart = off + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buffer.length) {
    throw new AppError('Malformed OOXML archive: truncated payload', 400, 'INVALID_FILE_SIGNATURE');
  }
  const slice = buffer.subarray(dataStart, dataEnd);
  if (entry.compressionMethod === 0) {
    if (slice.length > OOXML_MAX_SINGLE_ENTRY_BYTES) {
      throw new AppError('Archive entry exceeds size limit', 400, 'ARCHIVE_LIMIT_EXCEEDED');
    }
    return slice;
  }
  try {
    return zlib.inflateRawSync(slice, { maxOutputLength: OOXML_MAX_SINGLE_ENTRY_BYTES });
  } catch (err) {
    if (err?.code === 'ERR_BUFFER_TOO_LARGE') {
      throw new AppError('OOXML archive exceeds uncompressed limit', 400, 'ARCHIVE_LIMIT_EXCEEDED');
    }
    throw new AppError('Malformed OOXML archive stream', 400, 'INVALID_FILE_SIGNATURE');
  }
}

export function assertValidOoxmlArchive(buffer, extension) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    throw new AppError('Malformed OOXML archive', 400, 'INVALID_FILE_SIGNATURE');
  }
  if (!buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    throw new AppError(`File contents do not match .${extension} signature`, 400, 'INVALID_FILE_SIGNATURE');
  }

  const eocdOffset = findZipEocdOffset(buffer);
  if (eocdOffset === -1) {
    throw new AppError('Malformed OOXML archive: missing central directory', 400, 'INVALID_FILE_SIGNATURE');
  }

  const diskNumber = buffer.readUInt16LE(eocdOffset + 4);
  const cdStartDisk = buffer.readUInt16LE(eocdOffset + 6);
  const entriesOnDisk = buffer.readUInt16LE(eocdOffset + 8);
  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (
    diskNumber !== 0 ||
    cdStartDisk !== 0 ||
    entriesOnDisk !== totalEntries ||
    totalEntries === ZIP64_SENTINEL_16 ||
    cdSize === ZIP64_SENTINEL_32 ||
    cdOffset === ZIP64_SENTINEL_32 ||
    totalEntries === 0
  ) {
    throw new AppError('Unsupported or malformed OOXML archive structure', 400, 'INVALID_FILE_SIGNATURE');
  }
  if (totalEntries > OOXML_MAX_ENTRIES) {
    throw new AppError('Archive exceeds maximum allowed entry count', 400, 'ARCHIVE_LIMIT_EXCEEDED');
  }
  if (cdOffset + cdSize > eocdOffset) {
    throw new AppError('Invalid OOXML central directory bounds', 400, 'INVALID_FILE_SIGNATURE');
  }

  const entries = new Map();
  let cursor = cdOffset;
  let totalUncompressed = 0;

  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (cursor + 46 > cdOffset + cdSize || buffer.readUInt32LE(cursor) !== ZIP_CD_SIGNATURE) {
      throw new AppError('Invalid OOXML central directory entry', 400, 'INVALID_FILE_SIGNATURE');
    }

    const flags = buffer.readUInt16LE(cursor + 8);
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const fileNameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    const recordEnd = cursor + 46 + fileNameLen + extraLen + commentLen;

    if (recordEnd > cdOffset + cdSize || (flags & 0x0001) !== 0 || (compressionMethod !== 0 && compressionMethod !== 8)) {
      throw new AppError('Unsupported or encrypted OOXML archive entry', 400, 'INVALID_FILE_SIGNATURE');
    }
    if (
      compressedSize === ZIP64_SENTINEL_32 ||
      uncompressedSize === ZIP64_SENTINEL_32 ||
      localHeaderOffset === ZIP64_SENTINEL_32
    ) {
      throw new AppError('Unsupported ZIP64 extensions in OOXML archive', 400, 'INVALID_FILE_SIGNATURE');
    }
    if (uncompressedSize > OOXML_MAX_SINGLE_ENTRY_BYTES) {
      throw new AppError('OOXML entry exceeds maximum size', 400, 'ARCHIVE_LIMIT_EXCEEDED');
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > OOXML_MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new AppError('OOXML total uncompressed size exceeded', 400, 'ARCHIVE_LIMIT_EXCEEDED');
    }
    if (compressedSize > 0 && uncompressedSize > 1024 * 1024 && uncompressedSize / compressedSize > OOXML_MAX_COMPRESSION_RATIO) {
      throw new AppError('Suspicious compression ratio detected', 400, 'ARCHIVE_LIMIT_EXCEEDED');
    }

    const entryName = buffer.subarray(cursor + 46, cursor + 46 + fileNameLen).toString('utf8');
    if (!entryName || entryName.includes('\0') || entryName.includes('..') || entryName.startsWith('/') || entryName.includes('\\')) {
      throw new AppError('Unsafe entry path inside OOXML archive', 400, 'INVALID_FILE_SIGNATURE');
    }
    if (entries.has(entryName) || FORBIDDEN_ARCHIVE_ENTRY_REGEX.test(entryName) || FORBIDDEN_ARCHIVE_EXT_REGEX.test(entryName)) {
      throw new AppError('Disallowed or duplicate entry in OOXML archive', 400, 'UNSAFE_ARCHIVE_CONTENT');
    }
    if (extension === 'docx' && (entryName.startsWith('xl/') || entryName.startsWith('ppt/'))) {
      throw new AppError('Archive contents do not match DOCX format', 400, 'INVALID_FILE_SIGNATURE');
    }
    if (extension === 'xlsx' && (entryName.startsWith('word/') || entryName.startsWith('ppt/'))) {
      throw new AppError('Archive contents do not match XLSX format', 400, 'INVALID_FILE_SIGNATURE');
    }

    entries.set(entryName, { name: entryName, compressionMethod, compressedSize, uncompressedSize, localHeaderOffset });
    cursor = recordEnd;
  }

  const requiredEntries =
    extension === 'docx'
      ? ['[Content_Types].xml', '_rels/.rels', 'word/document.xml']
      : ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml'];

  for (const reqEntry of requiredEntries) {
    if (!entries.has(reqEntry)) {
      throw new AppError(`Invalid .${extension} package: missing '${reqEntry}'`, 400, 'INVALID_FILE_SIGNATURE');
    }
  }

  const contentTypesXml = readZipEntryBuffer(buffer, entries.get('[Content_Types].xml')).toString('utf8');
  const rootRelsXml = readZipEntryBuffer(buffer, entries.get('_rels/.rels')).toString('utf8');
  const primaryXml = readZipEntryBuffer(
    buffer,
    entries.get(extension === 'docx' ? 'word/document.xml' : 'xl/workbook.xml')
  ).toString('utf8');

  if (!contentTypesXml.includes('<Types') || !rootRelsXml.includes('<Relationships')) {
    throw new AppError(`Invalid .${extension} metadata XML`, 400, 'INVALID_FILE_SIGNATURE');
  }
  if (/macroEnabled|vbaProject/i.test(contentTypesXml)) {
    throw new AppError('Macro-enabled OOXML content is not permitted', 400, 'UNSAFE_ARCHIVE_CONTENT');
  }
  if (extension === 'docx' && (!contentTypesXml.includes('wordprocessingml') || !/<(?:w:)?document[\s>]/i.test(primaryXml))) {
    throw new AppError('Invalid DOCX payload', 400, 'INVALID_FILE_SIGNATURE');
  }
  if (extension === 'xlsx' && (!contentTypesXml.includes('spreadsheetml') || !/<(?:[a-z]+:)?workbook[\s>]/i.test(primaryXml))) {
    throw new AppError('Invalid XLSX payload', 400, 'INVALID_FILE_SIGNATURE');
  }
}

const EXTENSION_RULES = {
  pdf: {
    kind: 'pdf',
    mimeTypes: new Set(['application/pdf']),
    matchesSignature: (buf) => buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-'
  },
  png: {
    kind: 'image',
    mimeTypes: new Set(['image/png']),
    matchesSignature: (buf) =>
      buf.length >= 8 &&
      buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  },
  jpg: {
    kind: 'image',
    mimeTypes: new Set(['image/jpeg']),
    matchesSignature: (buf) =>
      buf.length >= 3 && buf.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
  },
  jpeg: {
    kind: 'image',
    mimeTypes: new Set(['image/jpeg']),
    matchesSignature: (buf) =>
      buf.length >= 3 && buf.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
  },
  webp: {
    kind: 'image',
    mimeTypes: new Set(['image/webp']),
    matchesSignature: (buf) =>
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
  },
  docx: {
    kind: 'document',
    mimeTypes: new Set([
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/octet-stream'
    ]),
    matchesSignature: (buf) => {
      assertValidOoxmlArchive(buf, 'docx');
      return true;
    }
  },
  xlsx: {
    kind: 'document',
    mimeTypes: new Set([
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/octet-stream'
    ]),
    matchesSignature: (buf) => {
      assertValidOoxmlArchive(buf, 'xlsx');
      return true;
    }
  },
  mp3: {
    kind: 'audio',
    mimeTypes: new Set(['audio/mpeg', 'audio/mp3']),
    matchesSignature: (buf) =>
      buf.length >= 3 &&
      (buf.subarray(0, 3).toString('ascii') === 'ID3' ||
        (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0))
  },
  wav: {
    kind: 'audio',
    mimeTypes: new Set(['audio/wav', 'audio/wave', 'audio/x-wav']),
    matchesSignature: (buf) =>
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WAVE'
  },
  ogg: {
    kind: 'audio',
    mimeTypes: new Set(['audio/ogg']),
    matchesSignature: (buf) => buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'OggS'
  },
  webm: {
    kind: 'audio',
    mimeTypes: new Set(['audio/webm', 'video/webm']),
    matchesSignature: (buf) =>
      buf.length >= 4 && buf.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
  }
};

export function sanitizeOriginalFilename(rawName = 'attachment') {
  const withoutNulls = String(rawName).replace(/\0/g, '');
  const base = path.basename(withoutNulls.replace(/\\/g, '/'));
  const cleaned = base.replace(/[\r\n<>:"/\\|?*]+/g, '_').trim();
  return (cleaned || 'attachment').slice(0, 180);
}

export function extractValidatedExtension(filename, mimeType) {
  const ext = path.extname(String(filename || '')).replace(/^\./, '').toLowerCase();
  const rule = EXTENSION_RULES[ext];
  if (!rule) {
    throw new AppError(
      'Unsupported file type. Allowed: PDF, PNG, JPG, JPEG, WEBP, DOCX, XLSX, MP3, WAV, OGG, WEBM',
      400,
      'INVALID_FILE_TYPE'
    );
  }
  const normalizedMime = String(mimeType || '').toLowerCase().split(';')[0].trim();
  if (!rule.mimeTypes.has(normalizedMime)) {
    throw new AppError(
      `Invalid MIME type '${normalizedMime || 'unknown'}' for .${ext} file`,
      400,
      'INVALID_FILE_TYPE'
    );
  }
  return { extension: ext, mimeType: normalizedMime, rule };
}

export function validateAttachmentFile(file) {
  const maxBytes = getMaxAttachmentBytes();
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw new AppError('Attachment file is required and cannot be empty', 400, 'VALIDATION_ERROR');
  }
  if (file.buffer.length > maxBytes) {
    throw new AppError(
      `Attachment size cannot exceed ${Math.round(maxBytes / (1024 * 1024))} MB`,
      400,
      'FILE_TOO_LARGE'
    );
  }

  const safeName = sanitizeOriginalFilename(file.originalname);
  const { extension, mimeType, rule } = extractValidatedExtension(safeName, file.mimetype);

  if (!rule.matchesSignature(file.buffer)) {
    throw new AppError(`File signature does not match .${extension}`, 400, 'INVALID_FILE_SIGNATURE');
  }

  const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');

  return {
    originalName: safeName,
    extension,
    mimeType,
    kind: rule.kind,
    sizeBytes: file.buffer.length,
    sha256
  };
}

export function attachmentUploadMiddleware(fieldName = 'file') {
  return (req, res, next) => {
    const upload = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: getMaxAttachmentBytes(), files: 1 },
      fileFilter: (r, file, cb) => {
        try {
          const safeName = sanitizeOriginalFilename(file.originalname);
          extractValidatedExtension(safeName, file.mimetype);
          return cb(null, true);
        } catch (error) {
          return cb(error);
        }
      }
    }).single(fieldName);

    upload(req, res, (err) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return next(new AppError('Attachment exceeds allowed file size limit', 400, 'FILE_TOO_LARGE'));
        }
        return next(new AppError(err.message, 400, 'UPLOAD_ERROR'));
      }
      return next(err);
    });
  };
}
