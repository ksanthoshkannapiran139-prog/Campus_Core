import ExcelJS from 'exceljs';
import { AppError } from './appError.js';
import { assertValidOoxmlArchive } from './fileSecurityUtils.js';
import { EXCEL_MAX_COLUMNS, EXCEL_MAX_FILE_SIZE, EXCEL_MAX_ROWS } from './excelMarksUtils.js';

function normalizeHeaderToken(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function extractCellText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    if (value instanceof Date) {
      return value.toISOString().slice(0, 10);
    }
    if (value.result !== undefined) return extractCellText(value.result);
    if (Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text || '').join('').trim();
    }
    if (value.text !== undefined) return String(value.text).trim();
  }
  return String(value).trim();
}

const STUDENT_HEADER_ALIASES = new Map([
  ['name', 'name'],
  ['studentname', 'name'],
  ['fullname', 'name'],
  ['email', 'email'],
  ['studentemail', 'email'],
  ['rollnumber', 'rollNumber'],
  ['rollno', 'rollNumber'],
  ['admissionnumber', 'admissionNumber'],
  ['admissionno', 'admissionNumber'],
  ['departmentcode', 'departmentCode'],
  ['deptcode', 'departmentCode'],
  ['coursecode', 'courseCode'],
  ['batchname', 'batchName'],
  ['batch', 'batchName'],
  ['sectionname', 'sectionName'],
  ['section', 'sectionName'],
  ['semester', 'semester'],
  ['currentsemester', 'semester'],
  ['sem', 'semester'],
  ['gender', 'gender'],
  ['phone', 'phone'],
  ['contactnumber', 'phone'],
  ['address', 'address'],
  ['academicstatus', 'academicStatus'],
  ['status', 'academicStatus']
]);

const PARENT_HEADER_ALIASES = new Map([
  ['parentname', 'parentName'],
  ['name', 'parentName'],
  ['fullname', 'parentName'],
  ['email', 'email'],
  ['parentemail', 'email'],
  ['contactnumber', 'contactNumber'],
  ['phone', 'contactNumber'],
  ['phonenumber', 'contactNumber'],
  ['mobile', 'contactNumber'],
  ['studentrollnumber', 'studentRollNumber'],
  ['rollnumber', 'studentRollNumber'],
  ['rollno', 'studentRollNumber'],
  ['relationship', 'relationship'],
  ['relation', 'relationship']
]);

export async function buildStudentImportTemplateBuffer() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Students');
  sheet.columns = [
    { header: 'name', key: 'name', width: 24 },
    { header: 'email', key: 'email', width: 28 },
    { header: 'rollNumber', key: 'rollNumber', width: 18 },
    { header: 'admissionNumber', key: 'admissionNumber', width: 20 },
    { header: 'departmentCode', key: 'departmentCode', width: 16 },
    { header: 'courseCode', key: 'courseCode', width: 14 },
    { header: 'batchName', key: 'batchName', width: 18 },
    { header: 'sectionName', key: 'sectionName', width: 14 },
    { header: 'semester', key: 'semester', width: 12 },
    { header: 'gender', key: 'gender', width: 12 },
    { header: 'phone', key: 'phone', width: 16 },
    { header: 'address', key: 'address', width: 28 },
    { header: 'academicStatus', key: 'academicStatus', width: 16 }
  ];
  sheet.getRow(1).font = { bold: true };

  const guide = workbook.addWorksheet('Instructions');
  guide.columns = [
    { header: 'Column', key: 'col', width: 22 },
    { header: 'Required', key: 'req', width: 12 },
    { header: 'Description / Allowed Values', key: 'desc', width: 65 }
  ];
  guide.getRow(1).font = { bold: true };
  guide.addRows([
    { col: 'name', req: 'Yes', desc: 'Full name of the student (2-120 characters).' },
    { col: 'email', req: 'Yes', desc: 'Unique student email address. Passwords are NEVER stored in Excel.' },
    { col: 'rollNumber', req: 'Yes', desc: 'Unique student roll number (e.g. CS2501).' },
    { col: 'admissionNumber', req: 'Yes', desc: 'Unique admission number (e.g. ADM202501).' },
    { col: 'departmentCode', req: 'Optional', desc: 'Department code cross-check against the course department.' },
    { col: 'courseCode', req: 'Yes', desc: 'Existing course code (e.g. BTECHCSE).' },
    { col: 'batchName', req: 'Yes', desc: 'Existing batch name under that course.' },
    { col: 'sectionName', req: 'Yes', desc: 'Existing section name for the batch & semester (e.g. A).' },
    { col: 'semester', req: 'Yes', desc: 'Positive integer semester within course totalSemesters.' },
    { col: 'gender', req: 'Optional', desc: 'male, female, or other.' },
    { col: 'phone', req: 'Optional', desc: 'Contact phone number.' },
    { col: 'address', req: 'Optional', desc: 'Residential address.' },
    { col: 'academicStatus', req: 'Optional', desc: 'active, graduated, dropped, or suspended (default: active).' }
  ]);

  const output = await workbook.xlsx.writeBuffer();
  return Buffer.from(output);
}

export async function buildParentImportTemplateBuffer() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Parents');
  sheet.columns = [
    { header: 'parentName', key: 'parentName', width: 24 },
    { header: 'email', key: 'email', width: 28 },
    { header: 'contactNumber', key: 'contactNumber', width: 18 },
    { header: 'studentRollNumber', key: 'studentRollNumber', width: 20 },
    { header: 'relationship', key: 'relationship', width: 16 }
  ];
  sheet.getRow(1).font = { bold: true };

  const guide = workbook.addWorksheet('Instructions');
  guide.columns = [
    { header: 'Column', key: 'col', width: 22 },
    { header: 'Required', key: 'req', width: 12 },
    { header: 'Description / Allowed Values', key: 'desc', width: 68 }
  ];
  guide.getRow(1).font = { bold: true };
  guide.addRows([
    { col: 'parentName', req: 'Yes', desc: 'Full name of the parent/guardian.' },
    { col: 'email', req: 'Yes', desc: 'Parent email address. Repeat same email on separate rows to link multiple children.' },
    { col: 'contactNumber', req: 'Yes', desc: 'Contact phone number (max 20 characters).' },
    { col: 'studentRollNumber', req: 'Yes', desc: 'Roll number of an existing student record.' },
    { col: 'relationship', req: 'Optional', desc: 'father, mother, or guardian (default: guardian). All imported links start as pending verification.' }
  ]);

  const output = await workbook.xlsx.writeBuffer();
  return Buffer.from(output);
}

async function parseImportWorkbook(buffer, aliasMap, requiredColumns) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError('Excel file is missing or empty', 400, 'VALIDATION_ERROR');
  }
  if (buffer.length > EXCEL_MAX_FILE_SIZE) {
    throw new AppError('Excel file size cannot exceed 5 MB', 400, 'FILE_TOO_LARGE');
  }

  assertValidOoxmlArchive(buffer, 'xlsx');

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
  const columnToField = new Map();
  for (let col = 1; col <= sheet.columnCount; col += 1) {
    const rawHeader = extractCellText(headerRow.getCell(col).value);
    const canonical = aliasMap.get(normalizeHeaderToken(rawHeader));
    if (canonical && !columnToField.has(canonical)) {
      columnToField.set(canonical, col);
    }
  }

  const missingHeaders = requiredColumns.filter((col) => !columnToField.has(col));
  if (missingHeaders.length > 0) {
    throw new AppError(
      `Missing required Excel columns: ${missingHeaders.join(', ')}`,
      400,
      'VALIDATION_ERROR'
    );
  }

  const rows = [];
  for (let rowNum = 2; rowNum <= sheet.rowCount; rowNum += 1) {
    const row = sheet.getRow(rowNum);
    const record = { rowNumber: rowNum };
    let hasValue = false;

    for (const [field, col] of columnToField.entries()) {
      const value = extractCellText(row.getCell(col).value);
      record[field] = value;
      if (value !== '') hasValue = true;
    }

    if (hasValue) {
      rows.push(record);
    }
  }

  if (rows.length === 0) {
    throw new AppError('Excel worksheet contains no data rows', 400, 'VALIDATION_ERROR');
  }

  return { rows };
}

export function parseStudentImportWorkbook(buffer) {
  return parseImportWorkbook(buffer, STUDENT_HEADER_ALIASES, [
    'name',
    'email',
    'rollNumber',
    'admissionNumber',
    'courseCode',
    'batchName',
    'sectionName',
    'semester'
  ]);
}

export function parseParentImportWorkbook(buffer) {
  return parseImportWorkbook(buffer, PARENT_HEADER_ALIASES, [
    'parentName',
    'email',
    'contactNumber',
    'studentRollNumber'
  ]);
}
