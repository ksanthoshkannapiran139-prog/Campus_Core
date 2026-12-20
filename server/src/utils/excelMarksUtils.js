import ExcelJS from 'exceljs';
import multer from 'multer';
import { AppError } from './appError.js';

export const EXCEL_MAX_FILE_SIZE = 5 * 1024 * 1024;
export const EXCEL_MAX_ROWS = 1000;
export const EXCEL_MAX_COLUMNS = 20;
const ZIP_MAGIC_BYTES = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

const ALLOWED_MIME_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/octet-stream'
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: EXCEL_MAX_FILE_SIZE,
    files: 1
  },
  fileFilter: (req, file, cb) => {
    const lowerName = (file.originalname || '').toLowerCase();
    if (!lowerName.endsWith('.xlsx') || !ALLOWED_MIME_TYPES.has(file.mimetype)) {
      return cb(new AppError('Only valid .xlsx Excel files are accepted', 400, 'INVALID_FILE_TYPE'));
    }
    return cb(null, true);
  }
});

export function excelUploadMiddleware(fieldName = 'file') {
  return (req, res, next) => {
    upload.single(fieldName)(req, res, (err) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return next(new AppError('Excel file size cannot exceed 5 MB', 400, 'FILE_TOO_LARGE'));
        }
        return next(new AppError(err.message, 400, 'UPLOAD_ERROR'));
      }
      return next(err);
    });
  };
}

export function assertValidXlsxBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    throw new AppError('Excel file is missing or empty', 400, 'VALIDATION_ERROR');
  }
  if (buffer.length > EXCEL_MAX_FILE_SIZE) {
    throw new AppError('Excel file size cannot exceed 5 MB', 400, 'FILE_TOO_LARGE');
  }
  if (!buffer.subarray(0, 4).equals(ZIP_MAGIC_BYTES)) {
    throw new AppError('Invalid .xlsx file signature', 400, 'INVALID_FILE_SIGNATURE');
  }
}

function extractCellText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    if (value.result !== undefined) return extractCellText(value.result);
    if (Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text || '').join('').trim();
    }
    if (value.text !== undefined) return String(value.text).trim();
  }
  return String(value).trim();
}

export async function buildAssessmentTemplateBuffer({
  assessmentType,
  subjectCode = '',
  sectionName = '',
  students = []
}) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(`${assessmentType}`.slice(0, 31));

  sheet.columns = [
    { header: 'rollNumber', key: 'rollNumber', width: 20 },
    { header: 'studentName', key: 'studentName', width: 28 },
    { header: 'marksObtained', key: 'marksObtained', width: 16 },
    { header: 'isAbsent', key: 'isAbsent', width: 12 },
    { header: 'remarks', key: 'remarks', width: 28 }
  ];

  sheet.getRow(1).font = { bold: true };

  if (students.length > 0) {
    for (const student of students) {
      sheet.addRow({
        rollNumber: student.rollNumber || '',
        studentName: student.name || '',
        marksObtained: '',
        isAbsent: 'false',
        remarks: ''
      });
    }
  } else {
    sheet.addRow({
      rollNumber: 'CS2501',
      studentName: `${subjectCode || 'SUB'} ${sectionName || 'A'} Sample`.trim(),
      marksObtained: 55.5,
      isAbsent: 'false',
      remarks: ''
    });
  }

  const output = await workbook.xlsx.writeBuffer();
  return Buffer.from(output);
}

export async function parseAssessmentWorkbook(buffer) {
  assertValidXlsxBuffer(buffer);

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    throw new AppError('Unable to read .xlsx workbook', 400, 'INVALID_EXCEL_FILE');
  }

  if (workbook.worksheets.length === 0 || workbook.worksheets.length > 5) {
    throw new AppError('Workbook must contain between 1 and 5 worksheets', 400, 'VALIDATION_ERROR');
  }

  const sheet = workbook.worksheets[0];
  if (sheet.columnCount > EXCEL_MAX_COLUMNS) {
    throw new AppError(`Excel sheet exceeds maximum ${EXCEL_MAX_COLUMNS} columns`, 400, 'VALIDATION_ERROR');
  }
  if (sheet.rowCount > EXCEL_MAX_ROWS + 1) {
    throw new AppError(`Excel sheet exceeds maximum ${EXCEL_MAX_ROWS} data rows`, 400, 'VALIDATION_ERROR');
  }

  const headerRow = sheet.getRow(1);
  const headers = [];
  for (let col = 1; col <= sheet.columnCount; col += 1) {
    headers.push(extractCellText(headerRow.getCell(col).value));
  }

  const requiredHeaders = ['rollNumber', 'marksObtained', 'isAbsent'];
  const missingHeaders = requiredHeaders.filter((h) => !headers.includes(h));
  if (missingHeaders.length > 0) {
    throw new AppError(
      `Missing required Excel headers: ${missingHeaders.join(', ')}`,
      400,
      'VALIDATION_ERROR'
    );
  }

  const headerIndex = new Map(headers.map((h, i) => [h, i + 1]));
  const rows = [];

  for (let rowNum = 2; rowNum <= sheet.rowCount; rowNum += 1) {
    const row = sheet.getRow(rowNum);
    const rollNumber = extractCellText(row.getCell(headerIndex.get('rollNumber')).value);
    const marksRaw = extractCellText(row.getCell(headerIndex.get('marksObtained')).value);
    const absentRaw = extractCellText(row.getCell(headerIndex.get('isAbsent')).value);
    const studentName = headerIndex.has('studentName')
      ? extractCellText(row.getCell(headerIndex.get('studentName')).value)
      : '';
    const remarks = headerIndex.has('remarks')
      ? extractCellText(row.getCell(headerIndex.get('remarks')).value)
      : '';

    if (!rollNumber && !marksRaw && !absentRaw && !studentName && !remarks) {
      continue;
    }

    rows.push({
      rowNumber: rowNum,
      rollNumber: rollNumber.toUpperCase(),
      studentName,
      marksRaw,
      absentRaw,
      remarks
    });
  }

  if (rows.length === 0) {
    throw new AppError('Excel worksheet contains no data rows', 400, 'VALIDATION_ERROR');
  }

  return { headers, rows };
}
