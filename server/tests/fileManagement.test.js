import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, it } from 'node:test';
import mongoose from 'mongoose';
import ExcelJS from 'exceljs';

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access-secret-key-for-unit-tests';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-key-for-unit-tests';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';

const { createApp } = await import('../src/app.js');
const { User } = await import('../src/models/userModel.js');
const { AuditLog } = await import('../src/models/auditLogModel.js');
const { FileRecord } = await import('../src/models/fileModel.js');
const { Student } = await import('../src/models/studentModel.js');
const { Staff } = await import('../src/models/staffModel.js');
const { Parent } = await import('../src/models/parentModel.js');
const { Section } = await import('../src/models/sectionModel.js');
const { Timetable } = await import('../src/models/timetableModel.js');
const { assertValidOoxmlArchive } = await import('../src/utils/fileSecurityUtils.js');
const { createLocalStorageProvider, resolveLocalStorageRoot, resolveSafeStoragePath } = await import('../src/storage/localStorageProvider.js');
const {
  getStorageProvider,
  resetStorageProvider,
  setStorageProviderForTesting,
  validateStorageConfiguration
} = await import('../src/storage/storageProvider.js');
const { reconcilePendingFileDeletions } = await import('../src/services/fileService.js');
const { createAccessToken } = await import('../src/utils/tokenUtils.js');

function buildTestZip(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const item of entries) {
    const nameBuf = Buffer.from(item.name, 'utf8');
    const rawBuf = Buffer.isBuffer(item.data) ? item.data : Buffer.from(item.data || '', 'utf8');
    const method = item.method ?? 8;
    const payload = item.corruptDeflate
      ? Buffer.from([0xde, 0xad, 0xbe, 0xef])
      : method === 8
        ? zlib.deflateRawSync(rawBuf)
        : rawBuf;
    const declaredUncompressed = item.spoofedUncompressedSize ?? rawBuf.length;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(payload.length, 18);
    lfh.writeUInt32LE(declaredUncompressed, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    localParts.push(lfh, nameBuf, payload);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt32LE(payload.length, 20);
    cdh.writeUInt32LE(declaredUncompressed, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt32LE(offset, 42);

    cdParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + payload.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

async function withServer(app, fn) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function makeQueryChain(result) {
  const chain = {
    sort: () => chain,
    skip: () => chain,
    limit: () => chain,
    select: () => chain,
    populate: () => chain,
    lean: async () => result,
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject)
  };
  return chain;
}

describe('Stage 3 Document & File Management Security & RBAC', () => {
  const stubs = [];
  let tempDir = null;

  function stubMethod(target, method, impl) {
    const original = target[method];
    target[method] = impl;
    stubs.push(() => {
      target[method] = original;
    });
  }

  afterEach(async () => {
    while (stubs.length) {
      stubs.pop()();
    }
    resetStorageProvider();
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
  });

  it('rejects path traversal storage keys and enforces upload signature, type, size, ownership, isolation, download, and delete', async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'campuscore-files-'));
    setStorageProviderForTesting(createLocalStorageProvider(tempDir));

    // Path traversal blocked directly at storage layer
    assert.throws(() => resolveSafeStoragePath('../outside.pdf', tempDir), /Invalid document storage key/);
    assert.throws(() => resolveSafeStoragePath('documents/../../secret.txt', tempDir), /Invalid document storage key/);

    const app = createApp();
    const dept1Id = new mongoose.Types.ObjectId();
    const dept2Id = new mongoose.Types.ObjectId();
    const secAId = new mongoose.Types.ObjectId();
    const secBId = new mongoose.Types.ObjectId();

    const adminUser = { _id: new mongoose.Types.ObjectId(), name: 'Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true };
    const principalUser = { _id: new mongoose.Types.ObjectId(), name: 'Principal', email: 'principal@campuscore.test', role: 'principal', isActive: true };
    const hod1User = { _id: new mongoose.Types.ObjectId(), name: 'HOD CSE', email: 'hod1@campuscore.test', role: 'hod', isActive: true };
    const staff1User = { _id: new mongoose.Types.ObjectId(), name: 'Staff One', email: 'staff1@campuscore.test', role: 'staff', isActive: true };
    const stu1User = { _id: new mongoose.Types.ObjectId(), name: 'Student One', email: 'stu1@campuscore.test', role: 'student', isActive: true };
    const stu2User = { _id: new mongoose.Types.ObjectId(), name: 'Student Two', email: 'stu2@campuscore.test', role: 'student', isActive: true };
    const parent1User = { _id: new mongoose.Types.ObjectId(), name: 'Parent One', email: 'parent1@campuscore.test', role: 'parent', isActive: true };

    const users = [adminUser, principalUser, hod1User, staff1User, stu1User, stu2User, parent1User];

    const hod1StaffId = new mongoose.Types.ObjectId();
    const staff1Id = new mongoose.Types.ObjectId();
    const staff2Id = new mongoose.Types.ObjectId();

    const staffDocs = [
      { _id: hod1StaffId, user: hod1User._id, employeeId: 'HOD1', department: dept1Id, assignedSubjects: [] },
      { _id: staff1Id, user: staff1User._id, employeeId: 'STF1', department: dept1Id, assignedSubjects: [] },
      { _id: staff2Id, user: new mongoose.Types.ObjectId(), employeeId: 'STF2', department: dept2Id, assignedSubjects: [] }
    ];

    const stu1Id = new mongoose.Types.ObjectId();
    const stu2Id = new mongoose.Types.ObjectId();
    const studentDocs = [
      { _id: stu1Id, user: stu1User._id, rollNumber: 'CS2501', department: dept1Id, course: new mongoose.Types.ObjectId(), batch: new mongoose.Types.ObjectId(), section: secAId },
      { _id: stu2Id, user: stu2User._id, rollNumber: 'EC2501', department: dept2Id, course: new mongoose.Types.ObjectId(), batch: new mongoose.Types.ObjectId(), section: secBId }
    ];

    const parentDoc = {
      _id: new mongoose.Types.ObjectId(),
      user: parent1User._id,
      linkedStudents: [
        { student: stu1Id, verificationStatus: 'verified' },
        { student: stu2Id, verificationStatus: 'pending' }
      ]
    };

    const fileRecords = [];

    stubMethod(User, 'findOne', ({ _id }) => ({
      select: async () => users.find((u) => u._id.toString() === _id?.toString()) || null
    }));
    stubMethod(Staff, 'findOne', ({ user }) =>
      makeQueryChain(staffDocs.find((s) => s.user.toString() === user?.toString()) || null)
    );
    stubMethod(Student, 'findOne', ({ user }) =>
      makeQueryChain(studentDocs.find((s) => s.user.toString() === user?.toString()) || null)
    );
    stubMethod(Student, 'findById', (id) =>
      makeQueryChain(studentDocs.find((s) => s._id.toString() === id?.toString()) || null)
    );
    stubMethod(Student, 'find', (filter = {}) => {
      const ids = filter._id?.$in ? new Set(filter._id.$in.map((id) => id.toString())) : null;
      const filtered = ids ? studentDocs.filter((s) => ids.has(s._id.toString())) : studentDocs;
      return makeQueryChain(filtered);
    });
    stubMethod(Parent, 'findOne', ({ user }) =>
      makeQueryChain(user?.toString() === parent1User._id.toString() ? parentDoc : null)
    );
    stubMethod(Section, 'find', ({ classAdvisor }) =>
      makeQueryChain(classAdvisor?.toString() === staff1Id.toString() ? [{ _id: secAId }] : [])
    );
    stubMethod(Timetable, 'find', () => makeQueryChain([]));

    stubMethod(FileRecord, 'create', async (payload) => {
      const doc = {
        _id: new mongoose.Types.ObjectId(),
        status: 'active',
        createdAt: new Date(),
        ...payload
      };
      fileRecords.push(doc);
      return doc;
    });
    stubMethod(FileRecord, 'findById', (id) =>
      makeQueryChain(fileRecords.find((f) => f._id.toString() === id?.toString()) || null)
    );
    stubMethod(FileRecord, 'updateOne', async (filter, update) => {
      const target = fileRecords.find((f) => {
        if (filter._id && f._id.toString() !== filter._id.toString()) return false;
        if (filter.status?.$ne && f.status === filter.status.$ne) return false;
        return true;
      });
      if (!target) return { matchedCount: 0, modifiedCount: 0 };
      Object.assign(target, update.$set || {});
      return { matchedCount: 1, modifiedCount: 1 };
    });
    stubMethod(FileRecord, 'deleteOne', async ({ _id }) => {
      const idx = fileRecords.findIndex((f) => f._id.toString() === _id?.toString());
      if (idx >= 0) fileRecords.splice(idx, 1);
      return { deletedCount: idx >= 0 ? 1 : 0 };
    });

    const stu1Token = createAccessToken(stu1User);
    const stu2Token = createAccessToken(stu2User);
    const parentToken = createAccessToken(parent1User);
    const hod1Token = createAccessToken(hod1User);
    const staff1Token = createAccessToken(staff1User);
    const principalToken = createAccessToken(principalUser);
    const adminToken = createAccessToken(adminUser);

    await withServer(app, async (baseUrl) => {
      // 1. Reject spoofed signature (.pdf with HTML payload)
      const spoofForm = new FormData();
      spoofForm.append('title', 'Spoofed PDF');
      spoofForm.append('category', 'student_certificate');
      spoofForm.append('ownerType', 'student');
      spoofForm.append('file', new Blob(['<html>bad</html>'], { type: 'application/pdf' }), '../../evil.pdf');

      const spoofRes = await fetch(`${baseUrl}/api/files`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${stu1Token}` },
        body: spoofForm
      });
      assert.equal(spoofRes.status, 400);

      // 2. Reject unsupported extension (.html)
      const htmlForm = new FormData();
      htmlForm.append('title', 'HTML script');
      htmlForm.append('category', 'student_certificate');
      htmlForm.append('ownerType', 'student');
      htmlForm.append('file', new Blob(['<script>alert(1)</script>'], { type: 'text/html' }), 'xss.html');

      const htmlRes = await fetch(`${baseUrl}/api/files`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${stu1Token}` },
        body: htmlForm
      });
      assert.equal(htmlRes.status, 400);

      // 3. Reject oversized file (> 5 MB)
      const bigBuffer = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(5 * 1024 * 1024 + 100, 0x20)]);
      const bigForm = new FormData();
      bigForm.append('title', 'Too big');
      bigForm.append('category', 'student_certificate');
      bigForm.append('ownerType', 'student');
      bigForm.append('file', new Blob([bigBuffer], { type: 'application/pdf' }), 'huge.pdf');

      const bigRes = await fetch(`${baseUrl}/api/files`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${stu1Token}` },
        body: bigForm
      });
      assert.equal(bigRes.status, 400);

      // 4. Student 1 uploads valid PDF certificate -> 201 and storageKey hidden
      const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
      const okForm = new FormData();
      okForm.append('title', 'Bonafide Certificate');
      okForm.append('category', 'student_certificate');
      okForm.append('ownerType', 'student');
      okForm.append('file', new Blob([pdfBytes], { type: 'application/pdf' }), 'bonafide.pdf');

      const uploadRes = await fetch(`${baseUrl}/api/files`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${stu1Token}` },
        body: okForm
      });
      assert.equal(uploadRes.status, 201);
      const uploadBody = await uploadRes.json();
      const uploadedId = uploadBody.data.file._id;
      assert.equal(uploadBody.data.file.storageKey, undefined);
      assert.equal(uploadBody.data.file.originalName, 'bonafide.pdf');

      // 5. Verified parent & HOD1 & Staff1 (advisor of secA) & Admin can download -> 200; discontinued Principal -> 403
      for (const tok of [stu1Token, parentToken, adminToken, hod1Token, staff1Token]) {
        const dlRes = await fetch(`${baseUrl}/api/files/${uploadedId}/download`, {
          headers: { Authorization: `Bearer ${tok}` }
        });
        assert.equal(dlRes.status, 200);
        assert.equal(dlRes.headers.get('x-content-type-options'), 'nosniff');
        const downloadedBuf = Buffer.from(await dlRes.arrayBuffer());
        assert.equal(downloadedBuf.equals(pdfBytes), true);
      }

      const principalDl = await fetch(`${baseUrl}/api/files/${uploadedId}/download`, {
        headers: { Authorization: `Bearer ${principalToken}` }
      });
      assert.equal(principalDl.status, 403);

      // 6. Unrelated Student 2 cannot download or delete -> 403
      const stu2Dl = await fetch(`${baseUrl}/api/files/${uploadedId}/download`, {
        headers: { Authorization: `Bearer ${stu2Token}` }
      });
      assert.equal(stu2Dl.status, 403);

      // 7. Parent & Principal cannot upload or delete -> 403
      const parentDel = await fetch(`${baseUrl}/api/files/${uploadedId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${parentToken}` }
      });
      assert.equal(parentDel.status, 403);

      const principalDel = await fetch(`${baseUrl}/api/files/${uploadedId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${principalToken}` }
      });
      assert.equal(principalDel.status, 403);

      // 8. Admin creates private identity doc for Student 2 (dept2, pending parent):
      // HOD1 (dept1), Staff1, Principal, and pending Parent MUST all get 403!
      const idForm = new FormData();
      idForm.append('title', 'Student 2 ID');
      idForm.append('category', 'student_identity');
      idForm.append('ownerType', 'student');
      idForm.append('student', stu2Id.toString());
      idForm.append('file', new Blob([pdfBytes], { type: 'application/pdf' }), 'id-card.pdf');

      const idUploadRes = await fetch(`${baseUrl}/api/files`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: idForm
      });
      assert.equal(idUploadRes.status, 201);
      const idDocId = (await idUploadRes.json()).data.file._id;

      for (const blockedTok of [hod1Token, staff1Token, principalToken, parentToken, stu1Token]) {
        const blockedRes = await fetch(`${baseUrl}/api/files/${idDocId}/download`, {
          headers: { Authorization: `Bearer ${blockedTok}` }
        });
        assert.equal(blockedRes.status, 403);
      }

      // 9. Student 1 deletes own uploaded certificate -> 200 and physical file removed
      const storedKey = fileRecords.find((f) => f._id.toString() === uploadedId).storageKey;
      const diskPath = resolveSafeStoragePath(storedKey, tempDir);
      await fs.access(diskPath); // exists before delete

      const delRes = await fetch(`${baseUrl}/api/files/${uploadedId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${stu1Token}` }
      });
      assert.equal(delRes.status, 200);
      await assert.rejects(fs.access(diskPath), { code: 'ENOENT' });
    });
  });

  it('validates OOXML archive structures and blocks spoofed, macro-enabled, malformed, and ZIP-bomb uploads', async () => {
    const validDocx = buildTestZip([
      {
        name: '[Content_Types].xml',
        data: '<Types><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
      },
      { name: '_rels/.rels', data: '<Relationships></Relationships>' },
      { name: 'word/document.xml', data: '<w:document><w:body/></w:document>' }
    ]);
    assert.doesNotThrow(() => assertValidOoxmlArchive(validDocx, 'docx'));

    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Marks').addRow(['CS2501', 65]);
    const validXlsx = Buffer.from(await wb.xlsx.writeBuffer());
    assert.doesNotThrow(() => assertValidOoxmlArchive(validXlsx, 'xlsx'));

    // Arbitrary ZIP renamed as DOCX/XLSX -> rejected
    const arbitraryZip = buildTestZip([{ name: 'hello.txt', data: 'not office' }]);
    assert.throws(() => assertValidOoxmlArchive(arbitraryZip, 'docx'), /missing required entry/i);
    assert.throws(() => assertValidOoxmlArchive(arbitraryZip, 'xlsx'), /missing required entry/i);

    // Cross-format spoofing (XLSX bytes tested as DOCX) -> rejected
    assert.throws(() => assertValidOoxmlArchive(validXlsx, 'docx'), /DOCX structure|missing required entry/i);
    assert.throws(() => assertValidOoxmlArchive(validDocx, 'xlsx'), /XLSX structure|missing required entry/i);

    // Macro-enabled / suspicious binary entry -> rejected
    const macroDocx = buildTestZip([
      {
        name: '[Content_Types].xml',
        data: '<Types><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
      },
      { name: '_rels/.rels', data: '<Relationships/>' },
      { name: 'word/document.xml', data: '<w:document/>' },
      { name: 'word/vbaProject.bin', data: 'macro' }
    ]);
    assert.throws(() => assertValidOoxmlArchive(macroDocx, 'docx'), /not permitted/i);

    // Malformed deflate stream -> rejected
    const corruptDeflateZip = buildTestZip([
      {
        name: '[Content_Types].xml',
        data: '<Types><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
      },
      { name: '_rels/.rels', data: '<Relationships/>' },
      { name: 'word/document.xml', data: '<w:document/>', corruptDeflate: true }
    ]);
    assert.throws(() => assertValidOoxmlArchive(corruptDeflateZip, 'docx'), /Malformed|corrupted/i);

    // Entry count limit (> 250 entries) -> rejected
    const manyEntries = Array.from({ length: 251 }, (_, i) => ({
      name: `word/item-${i}.xml`,
      data: '<x/>',
      method: 0
    }));
    const entryBombZip = buildTestZip(manyEntries);
    assert.throws(() => assertValidOoxmlArchive(entryBombZip, 'docx'), /entry count/i);

    // Spoofed header ZIP bomb (header claims 100 bytes, actual inflate > 15 MB) -> halted by maxOutputLength
    const hugeXml = `<w:document>${'A'.repeat(15 * 1024 * 1024 + 5000)}</w:document>`;
    const inflatedBombZip = buildTestZip([
      {
        name: '[Content_Types].xml',
        data: '<Types><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        method: 0
      },
      { name: '_rels/.rels', data: '<Relationships/>', method: 0 },
      { name: 'word/document.xml', data: hugeXml, method: 8, spoofedUncompressedSize: 120 }
    ]);
    assert.throws(() => assertValidOoxmlArchive(inflatedBombZip, 'docx'), /uncompressed size/i);
  });

  it('enforces explicit storage provider configuration and rejects unknown/public paths without fallback', () => {
    const prevEnv = {
      NODE_ENV: process.env.NODE_ENV,
      FILE_STORAGE_PROVIDER: process.env.FILE_STORAGE_PROVIDER,
      LOCAL_STORAGE_DIR: process.env.LOCAL_STORAGE_DIR
    };

    try {
      process.env.FILE_STORAGE_PROVIDER = 'ftp';
      assert.throws(() => getStorageProvider(), /Unknown FILE_STORAGE_PROVIDER/i);
      assert.throws(() => validateStorageConfiguration(), /Unknown FILE_STORAGE_PROVIDER/i);

      process.env.FILE_STORAGE_PROVIDER = 's3';
      assert.throws(() => getStorageProvider(), /not available in this environment/i);

      process.env.NODE_ENV = 'production';
      delete process.env.FILE_STORAGE_PROVIDER;
      assert.throws(() => validateStorageConfiguration(), /must be explicitly configured in production/i);

      process.env.FILE_STORAGE_PROVIDER = 'local';
      delete process.env.LOCAL_STORAGE_DIR;
      assert.throws(() => validateStorageConfiguration(), /LOCAL_STORAGE_DIR must be explicitly configured/i);

      process.env.LOCAL_STORAGE_DIR = path.resolve(process.cwd(), '..', 'Client', 'public');
      assert.throws(() => resolveLocalStorageRoot(), /outside public static/i);
    } finally {
      if (prevEnv.NODE_ENV === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv.NODE_ENV;
      if (prevEnv.FILE_STORAGE_PROVIDER === undefined) delete process.env.FILE_STORAGE_PROVIDER;
      else process.env.FILE_STORAGE_PROVIDER = prevEnv.FILE_STORAGE_PROVIDER;
      if (prevEnv.LOCAL_STORAGE_DIR === undefined) delete process.env.LOCAL_STORAGE_DIR;
      else process.env.LOCAL_STORAGE_DIR = prevEnv.LOCAL_STORAGE_DIR;
    }
  });

  it('preserves delete consistency across filesystem/DB failures, audits failures safely, and reconciles pending deletions', async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'campuscore-del-consistency-'));
    const realProvider = createLocalStorageProvider(tempDir);
    let failStorageDelete = true;
    let failDbDelete = false;

    setStorageProviderForTesting({
      providerName: 'local',
      saveFile: (args) => realProvider.saveFile(args),
      readFileStream: (args) => realProvider.readFileStream(args),
      deleteFile: async (args) => {
        if (failStorageDelete) {
          const err = new Error(`EACCES: permission denied, unlink '${path.join(tempDir, args.storageKey)}'`);
          err.code = 'EACCES';
          throw err;
        }
        return realProvider.deleteFile(args);
      }
    });

    const app = createApp();
    const adminUser = { _id: new mongoose.Types.ObjectId(), name: 'Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true };
    const auditEntries = [];
    const fileRecords = [];

    stubMethod(User, 'findOne', ({ _id }) => ({
      select: async () => (_id?.toString() === adminUser._id.toString() ? adminUser : null)
    }));
    stubMethod(AuditLog, 'create', async (entry) => {
      auditEntries.push(entry);
      return entry;
    });
    stubMethod(FileRecord, 'create', async (payload) => {
      const doc = { _id: new mongoose.Types.ObjectId(), status: 'active', createdAt: new Date(), ...payload };
      fileRecords.push(doc);
      return doc;
    });
    stubMethod(FileRecord, 'findById', (id) =>
      makeQueryChain(fileRecords.find((f) => f._id.toString() === id?.toString()) || null)
    );
    stubMethod(FileRecord, 'find', (filter = {}) =>
      makeQueryChain(fileRecords.filter((f) => !filter.status || f.status === filter.status))
    );
    stubMethod(FileRecord, 'updateOne', async (filter, update) => {
      const target = fileRecords.find((f) => {
        if (filter._id && f._id.toString() !== filter._id.toString()) return false;
        if (filter.status?.$ne && f.status === filter.status.$ne) return false;
        return true;
      });
      if (!target) return { matchedCount: 0, modifiedCount: 0 };
      Object.assign(target, update.$set || {});
      return { matchedCount: 1, modifiedCount: 1 };
    });
    stubMethod(FileRecord, 'deleteOne', async ({ _id }) => {
      if (failDbDelete) {
        throw new Error('Simulated MongoDB deleteOne outage');
      }
      const idx = fileRecords.findIndex((f) => f._id.toString() === _id?.toString());
      if (idx >= 0) fileRecords.splice(idx, 1);
      return { deletedCount: idx >= 0 ? 1 : 0 };
    });

    const adminToken = createAccessToken(adminUser);

    await withServer(app, async (baseUrl) => {
      const pdfBytes = Buffer.from('%PDF-1.4\n%%EOF');
      const form = new FormData();
      form.append('title', 'Institution Calendar PDF');
      form.append('category', 'academic_document');
      form.append('ownerType', 'institution');
      form.append('file', new Blob([pdfBytes], { type: 'application/pdf' }), 'calendar.pdf');

      const uploadRes = await fetch(`${baseUrl}/api/files`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: form
      });
      assert.equal(uploadRes.status, 201);
      const fileId = (await uploadRes.json()).data.file._id;

      // Case A: Filesystem deletion failure rolls back status to active and logs failure without disk path
      const delFailStorage = await fetch(`${baseUrl}/api/files/${fileId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(delFailStorage.status, 500);
      assert.equal(fileRecords.length, 1);
      assert.equal(fileRecords[0].status, 'active');

      const storageFailAudit = auditEntries.find((a) => a.action === 'file.delete' && a.status === 'failure');
      assert.ok(storageFailAudit);
      assert.equal(storageFailAudit.metadata.stage, 'storage_delete');
      assert.equal(JSON.stringify(storageFailAudit).includes(tempDir), false);

      const stillDownloadable = await fetch(`${baseUrl}/api/files/${fileId}/download`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(stillDownloadable.status, 200);

      // Case B: Storage succeeds, MongoDB deleteOne fails -> metadata stays pending_delete (returns 404, not stale active)
      failStorageDelete = false;
      failDbDelete = true;
      const delFailDb = await fetch(`${baseUrl}/api/files/${fileId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(delFailDb.status, 500);
      assert.equal(fileRecords[0].status, 'pending_delete');

      const dbFailAudit = auditEntries.find(
        (a) => a.action === 'file.delete' && a.status === 'failure' && a.metadata.stage === 'metadata_delete'
      );
      assert.ok(dbFailAudit);

      const hiddenAfterDbFail = await fetch(`${baseUrl}/api/files/${fileId}/download`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(hiddenAfterDbFail.status, 404);

      // Case C: Reconciliation cleans up pending_delete record cleanly once DB recovers
      failDbDelete = false;
      const rec = await reconcilePendingFileDeletions();
      assert.equal(rec.reconciledCount, 1);
      assert.equal(rec.failedCount, 0);
      assert.equal(fileRecords.length, 0);
    });
  });
});
