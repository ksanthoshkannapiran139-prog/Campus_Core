import 'dotenv/config';
import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';
import { User } from '../models/userModel.js';
import { Department } from '../models/departmentModel.js';
import { Course } from '../models/courseModel.js';
import { Batch } from '../models/batchModel.js';
import { Subject } from '../models/subjectModel.js';
import { Section } from '../models/sectionModel.js';
import { Staff } from '../models/staffModel.js';
import { Student } from '../models/studentModel.js';
import { Parent } from '../models/parentModel.js';
import { Timetable } from '../models/timetableModel.js';
import { Attendance } from '../models/attendanceModel.js';
import { Examination } from '../models/examinationModel.js';
import { Result } from '../models/resultModel.js';
import { AcademicEvent } from '../models/academicEventModel.js';
import {
  calculateSubjectResult,
  compileExamResult,
  getAllowedAssessments,
  resolvePaperCategory
} from '../utils/gradeCalculator.js';

const ACADEMIC_YEAR = '2026-2027';

function createTracker() {
  const stats = {};
  const ensure = (col) => {
    if (!stats[col]) stats[col] = { created: 0, reused: 0, skipped: 0 };
    return stats[col];
  };
  return {
    addCreated: (col, n = 1) => { ensure(col).created += n; },
    addReused: (col, n = 1) => { ensure(col).reused += n; },
    addSkipped: (col, n = 1) => { ensure(col).skipped += n; },
    summary: () => stats
  };
}

function assertDevelopmentSafety() {
  if (process.env.NODE_ENV !== 'development') {
    throw new Error(`Safety stop: NODE_ENV must be 'development', got '${process.env.NODE_ENV || 'undefined'}'.`);
  }
  const password = process.env.SEED_DEFAULT_PASSWORD;
  if (!password || password.includes('<') || password.length < 12) {
    throw new Error('Safety stop: SEED_DEFAULT_PASSWORD must be configured (min 12 chars) in server/.env.');
  }
  const uri = process.env.MONGO_URI || '';
  if (!uri || uri.includes('<')) {
    throw new Error('Safety stop: MONGO_URI is missing or contains unresolved placeholders.');
  }
  if (/prod|production/i.test(uri)) {
    throw new Error('Safety stop: MONGO_URI appears to reference a production resource.');
  }
}

function assertConnectedDatabaseSafety() {
  const dbName = mongoose.connection.name;
  const host = mongoose.connection.host || '';
  if (dbName !== 'campuscore') {
    throw new Error(`Safety stop: Connected database name must be 'campuscore', got '${dbName}'.`);
  }
  if (!host.includes('mongodb.net')) {
    throw new Error(`Safety stop: Expected MongoDB Atlas development cluster host, got '${host}'.`);
  }
  console.log(`[Safety Verified] NODE_ENV=development | Cluster=${host} | DB=${dbName}`);
}

const SEED_ANCHOR_UTC_MS = Date.UTC(2026, 11, 22);

function utcDay(daysOffset) {
  return new Date(SEED_ANCHOR_UTC_MS + daysOffset * 24 * 60 * 60 * 1000);
}

const DEPARTMENTS_SPEC = [
  { code: 'CSE', name: 'Computer Science & Engineering', description: 'Systems, AI, and Software Engineering' },
  { code: 'ECE', name: 'Electronics & Communication Engineering', description: 'VLSI, Embedded Systems, and Signal Processing' },
  { code: 'MECH', name: 'Mechanical Engineering', description: 'Thermodynamics, Robotics, and CAD/CAM' },
  { code: 'IT', name: 'Information Technology', description: 'Cloud Computing, Security, and Web Systems' },
  { code: 'MBA', name: 'Management Studies', description: 'Business Analytics, Finance, and Operations' }
];

const COURSES_SPEC = [
  { code: 'BE-CSE', name: 'B.E. Computer Science & Engineering', dept: 'CSE', degreeType: 'UG', durationYears: 4, totalSemesters: 8 },
  { code: 'ME-CSE', name: 'M.E. Computer Science & Engineering', dept: 'CSE', degreeType: 'PG', durationYears: 2, totalSemesters: 4 },
  { code: 'BE-ECE', name: 'B.E. Electronics & Communication', dept: 'ECE', degreeType: 'UG', durationYears: 4, totalSemesters: 8 },
  { code: 'ME-VLSI', name: 'M.E. VLSI Design', dept: 'ECE', degreeType: 'PG', durationYears: 2, totalSemesters: 4 },
  { code: 'BE-MECH', name: 'B.E. Mechanical Engineering', dept: 'MECH', degreeType: 'UG', durationYears: 4, totalSemesters: 8 },
  { code: 'ME-CAD', name: 'M.E. CAD/CAM Engineering', dept: 'MECH', degreeType: 'PG', durationYears: 2, totalSemesters: 4 },
  { code: 'BTECH-IT', name: 'B.Tech Information Technology', dept: 'IT', degreeType: 'UG', durationYears: 4, totalSemesters: 8 },
  { code: 'MTECH-DS', name: 'M.Tech Data Science', dept: 'IT', degreeType: 'PG', durationYears: 2, totalSemesters: 4 },
  { code: 'MBA-GEN', name: 'Master of Business Administration', dept: 'MBA', degreeType: 'PG', durationYears: 2, totalSemesters: 4 }
];

const BATCHES_SPEC = [
  { key: 'CSE-23', name: '2023-2027', course: 'BE-CSE', startYear: 2023, endYear: 2027, currentSemester: 7 },
  { key: 'CSE-24', name: '2024-2028', course: 'BE-CSE', startYear: 2024, endYear: 2028, currentSemester: 5 },
  { key: 'ECE-24', name: '2024-2028', course: 'BE-ECE', startYear: 2024, endYear: 2028, currentSemester: 5 },
  { key: 'ECE-25', name: '2025-2029', course: 'BE-ECE', startYear: 2025, endYear: 2029, currentSemester: 3 },
  { key: 'MECH-23', name: '2023-2027', course: 'BE-MECH', startYear: 2023, endYear: 2027, currentSemester: 7 },
  { key: 'MECH-24', name: '2024-2028', course: 'BE-MECH', startYear: 2024, endYear: 2028, currentSemester: 5 },
  { key: 'IT-24', name: '2024-2028', course: 'BTECH-IT', startYear: 2024, endYear: 2028, currentSemester: 5 },
  { key: 'IT-25', name: '2025-2029', course: 'BTECH-IT', startYear: 2025, endYear: 2029, currentSemester: 3 },
  { key: 'MBA-25', name: '2025-2027', course: 'MBA-GEN', startYear: 2025, endYear: 2027, currentSemester: 3 }
];

const SECTIONS_SPEC = [
  { key: 'CSE7A', batchKey: 'CSE-23', name: 'A', semester: 7, room: 'CS-401', studentCount: 6 },
  { key: 'CSE7B', batchKey: 'CSE-23', name: 'B', semester: 7, room: 'CS-402', studentCount: 6 },
  { key: 'CSE5A', batchKey: 'CSE-24', name: 'A', semester: 5, room: 'CS-301', studentCount: 7 },
  { key: 'CSE5B', batchKey: 'CSE-24', name: 'B', semester: 5, room: 'CS-302', studentCount: 6 },
  { key: 'CSE5C', batchKey: 'CSE-24', name: 'C', semester: 5, room: 'CS-303', studentCount: 6 },
  { key: 'ECE5A', batchKey: 'ECE-24', name: 'A', semester: 5, room: 'EC-301', studentCount: 6 },
  { key: 'ECE5B', batchKey: 'ECE-24', name: 'B', semester: 5, room: 'EC-302', studentCount: 6 },
  { key: 'ECE5C', batchKey: 'ECE-24', name: 'C', semester: 5, room: 'EC-303', studentCount: 6 },
  { key: 'ECE3A', batchKey: 'ECE-25', name: 'A', semester: 3, room: 'EC-201', studentCount: 6 },
  { key: 'ECE3B', batchKey: 'ECE-25', name: 'B', semester: 3, room: 'EC-202', studentCount: 6 },
  { key: 'MECH7A', batchKey: 'MECH-23', name: 'A', semester: 7, room: 'ME-401', studentCount: 6 },
  { key: 'MECH7B', batchKey: 'MECH-23', name: 'B', semester: 7, room: 'ME-402', studentCount: 6 },
  { key: 'MECH5A', batchKey: 'MECH-24', name: 'A', semester: 5, room: 'ME-301', studentCount: 6 },
  { key: 'MECH5B', batchKey: 'MECH-24', name: 'B', semester: 5, room: 'ME-302', studentCount: 6 },
  { key: 'IT5A', batchKey: 'IT-24', name: 'A', semester: 5, room: 'IT-301', studentCount: 6 },
  { key: 'IT5B', batchKey: 'IT-24', name: 'B', semester: 5, room: 'IT-302', studentCount: 6 },
  { key: 'IT3A', batchKey: 'IT-25', name: 'A', semester: 3, room: 'IT-201', studentCount: 6 },
  { key: 'IT3B', batchKey: 'IT-25', name: 'B', semester: 3, room: 'IT-202', studentCount: 6 },
  { key: 'MBA3A', batchKey: 'MBA-25', name: 'A', semester: 3, room: 'MB-201', studentCount: 6 },
  { key: 'MBA3B', batchKey: 'MBA-25', name: 'B', semester: 3, room: 'MB-202', studentCount: 6 },
  { key: 'MBA1A', batchKey: 'MBA-25', name: 'A', semester: 1, room: 'MB-101', studentCount: 6 },
  { key: 'MBA1B', batchKey: 'MBA-25', name: 'B', semester: 1, room: 'MB-102', studentCount: 5 }
];

const SUBJECTS_SPEC = [
  { code: 'CS501', name: 'Distributed Systems', course: 'BE-CSE', semester: 5, credits: 4, type: 'theory' },
  { code: 'CS502', name: 'Database Management Systems', course: 'BE-CSE', semester: 5, credits: 4, type: 'theory' },
  { code: 'CS503', name: 'Computer Networks', course: 'BE-CSE', semester: 5, credits: 3, type: 'theory' },
  { code: 'CS504', name: 'Cloud Architecture Elective', course: 'BE-CSE', semester: 5, credits: 3, type: 'elective' },
  { code: 'CS505', name: 'DBMS & Systems Lab', course: 'BE-CSE', semester: 5, credits: 2, type: 'practical' },
  { code: 'CS701', name: 'Machine Learning', course: 'BE-CSE', semester: 7, credits: 4, type: 'theory' },
  { code: 'CS702', name: 'Compiler Design', course: 'BE-CSE', semester: 7, credits: 3, type: 'theory' },
  { code: 'CS703', name: 'Deep Learning Elective', course: 'BE-CSE', semester: 7, credits: 3, type: 'elective' },
  { code: 'CS704', name: 'ML & AI Lab', course: 'BE-CSE', semester: 7, credits: 2, type: 'practical' },
  { code: 'MC101', name: 'Advanced Algorithms', course: 'ME-CSE', semester: 1, credits: 4, type: 'theory' },
  { code: 'MC102', name: 'High Performance Computing Lab', course: 'ME-CSE', semester: 1, credits: 2, type: 'practical' },

  { code: 'EC501', name: 'Digital Signal Processing', course: 'BE-ECE', semester: 5, credits: 4, type: 'theory' },
  { code: 'EC502', name: 'Microcontrollers & Embedded Systems', course: 'BE-ECE', semester: 5, credits: 4, type: 'theory' },
  { code: 'EC503', name: 'IoT Systems Elective', course: 'BE-ECE', semester: 5, credits: 3, type: 'elective' },
  { code: 'EC504', name: 'DSP & Embedded Lab', course: 'BE-ECE', semester: 5, credits: 2, type: 'practical' },
  { code: 'EC301', name: 'Analog Electronic Circuits', course: 'BE-ECE', semester: 3, credits: 4, type: 'theory' },
  { code: 'EC302', name: 'Signals & Systems', course: 'BE-ECE', semester: 3, credits: 4, type: 'theory' },
  { code: 'EC303', name: 'Nanoelectronics Elective', course: 'BE-ECE', semester: 3, credits: 3, type: 'elective' },
  { code: 'EC304', name: 'Analog Circuits Lab', course: 'BE-ECE', semester: 3, credits: 2, type: 'practical' },
  { code: 'VL101', name: 'CMOS VLSI Design', course: 'ME-VLSI', semester: 1, credits: 4, type: 'theory' },

  { code: 'ME701', name: 'Finite Element Analysis', course: 'BE-MECH', semester: 7, credits: 4, type: 'theory' },
  { code: 'ME702', name: 'Mechatronics & Automation', course: 'BE-MECH', semester: 7, credits: 4, type: 'theory' },
  { code: 'ME703', name: 'Robotics Elective', course: 'BE-MECH', semester: 7, credits: 3, type: 'elective' },
  { code: 'ME704', name: 'CAD/CAM Simulation Lab', course: 'BE-MECH', semester: 7, credits: 2, type: 'practical' },
  { code: 'ME501', name: 'Heat & Mass Transfer', course: 'BE-MECH', semester: 5, credits: 4, type: 'theory' },
  { code: 'ME502', name: 'Design of Machine Elements', course: 'BE-MECH', semester: 5, credits: 4, type: 'theory' },
  { code: 'ME503', name: 'Renewable Energy Elective', course: 'BE-MECH', semester: 5, credits: 3, type: 'elective' },
  { code: 'ME504', name: 'Thermal Engineering Lab', course: 'BE-MECH', semester: 5, credits: 2, type: 'practical' },
  { code: 'CD101', name: 'Geometric Modeling', course: 'ME-CAD', semester: 1, credits: 4, type: 'theory' },

  { code: 'IT501', name: 'Web & API Engineering', course: 'BTECH-IT', semester: 5, credits: 4, type: 'theory' },
  { code: 'IT502', name: 'Information Security', course: 'BTECH-IT', semester: 5, credits: 4, type: 'theory' },
  { code: 'IT503', name: 'DevOps & Containers Elective', course: 'BTECH-IT', semester: 5, credits: 3, type: 'elective' },
  { code: 'IT504', name: 'Full-Stack Security Lab', course: 'BTECH-IT', semester: 5, credits: 2, type: 'practical' },
  { code: 'IT301', name: 'Data Structures & Algorithms', course: 'BTECH-IT', semester: 3, credits: 4, type: 'theory' },
  { code: 'IT302', name: 'Object Oriented Programming', course: 'BTECH-IT', semester: 3, credits: 4, type: 'theory' },
  { code: 'IT303', name: 'UI/UX Foundations Elective', course: 'BTECH-IT', semester: 3, credits: 3, type: 'elective' },
  { code: 'IT304', name: 'DSA Programming Lab', course: 'BTECH-IT', semester: 3, credits: 2, type: 'practical' },
  { code: 'DS101', name: 'Statistical Data Mining', course: 'MTECH-DS', semester: 1, credits: 4, type: 'theory' },

  { code: 'MB301', name: 'Corporate Finance', course: 'MBA-GEN', semester: 3, credits: 4, type: 'theory' },
  { code: 'MB302', name: 'Strategic Management', course: 'MBA-GEN', semester: 3, credits: 4, type: 'theory' },
  { code: 'MB303', name: 'Business Analytics Elective', course: 'MBA-GEN', semester: 3, credits: 3, type: 'elective' },
  { code: 'MB304', name: 'Analytics Modeling Lab', course: 'MBA-GEN', semester: 3, credits: 2, type: 'practical' },
  { code: 'MB101', name: 'Managerial Economics', course: 'MBA-GEN', semester: 1, credits: 4, type: 'theory' },
  { code: 'MB102', name: 'Organizational Behavior', course: 'MBA-GEN', semester: 1, credits: 4, type: 'theory' },
  { code: 'MB103', name: 'Marketing Management', course: 'MBA-GEN', semester: 1, credits: 3, type: 'theory' },
  { code: 'MB104', name: 'Spreadsheet Decision Lab', course: 'MBA-GEN', semester: 1, credits: 2, type: 'practical' }
];

const PERIOD_TIMES = [
  { periodNumber: 1, startTime: '09:00', endTime: '09:50' },
  { periodNumber: 2, startTime: '10:00', endTime: '10:50' },
  { periodNumber: 3, startTime: '11:05', endTime: '11:55' },
  { periodNumber: 4, startTime: '13:00', endTime: '13:50' },
  { periodNumber: 5, startTime: '14:00', endTime: '14:50' }
];

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];

const FIRST_NAMES = [
  'Aarav', 'Ananya', 'Rohan', 'Diya', 'Karthik', 'Meera', 'Vikram', 'Sneha',
  'Aditya', 'Pooja', 'Siddharth', 'Nandini', 'Pranav', 'Kavya', 'Harish', 'Shruti',
  'Nikhil', 'Ishita', 'Arjun', 'Rhea', 'Varun', 'Tanvi', 'Gaurav', 'Neha',
  'Manish', 'Swati', 'Deepak', 'Aishwarya', 'Kiran', 'Bhavana'
];
const LAST_NAMES = [
  'Iyer', 'Sharma', 'Patel', 'Nair', 'Reddy', 'Kulkarni', 'Desai', 'Rao',
  'Menon', 'Verma', 'Joshi', 'Pillai', 'Bhat', 'Gupta', 'Srinivasan', 'Krishnan'
];

async function batchEnsure(Model, collectionName, specs, keyFn, existingKeyFn, tracker) {
  const existingDocs = await Model.find().lean();
  const map = new Map();
  for (const doc of existingDocs) {
    map.set(existingKeyFn(doc), doc);
  }

  const toInsert = [];
  for (const spec of specs) {
    const k = keyFn(spec);
    if (map.has(k)) {
      tracker.addReused(collectionName, 1);
    } else {
      toInsert.push(spec);
    }
  }

  if (toInsert.length > 0) {
    const inserted = await Model.insertMany(toInsert, { ordered: true });
    tracker.addCreated(collectionName, inserted.length);
    for (const doc of inserted) {
      const plain = doc.toObject();
      map.set(existingKeyFn(plain), plain);
    }
  }

  return map;
}

async function runSeed() {
  assertDevelopmentSafety();
  await connectDatabase();
  assertConnectedDatabaseSafety();

  const tracker = createTracker();
  const passwordHash = await bcrypt.hash(process.env.SEED_DEFAULT_PASSWORD, 12);

  // Build desired User specs upfront (260 users total when fresh)
  const hodSpecs = [
    { dept: 'CSE', email: 'hod@campuscore.test', name: 'Dr. Priya Sharma (HOD CSE)', employeeId: 'EMP-HOD-CSE', qual: 'Ph.D. Computer Science', spec: 'Distributed Systems' },
    { dept: 'ECE', email: 'hod.ece@campuscore.test', name: 'Dr. Arvind Narayanan', employeeId: 'EMP-HOD-ECE', qual: 'Ph.D. VLSI', spec: 'Low-Power VLSI' },
    { dept: 'MECH', email: 'hod.mech@campuscore.test', name: 'Dr. Rajeshwar Kulkarni', employeeId: 'EMP-HOD-MECH', qual: 'Ph.D. Thermal Engg', spec: 'Computational Fluid Dynamics' },
    { dept: 'IT', email: 'hod.it@campuscore.test', name: 'Dr. Snehalata Deshmukh', employeeId: 'EMP-HOD-IT', qual: 'Ph.D. Information Security', spec: 'Cryptography & Cloud' },
    { dept: 'MBA', email: 'hod.mba@campuscore.test', name: 'Dr. Madhavan Nair', employeeId: 'EMP-HOD-MBA', qual: 'Ph.D. Management', spec: 'Financial Analytics' }
  ];

  const facultySpecs = [];
  for (const deptSpec of DEPARTMENTS_SPEC) {
    const dCode = deptSpec.code;
    for (let i = 1; i <= 4; i++) {
      const isExistingTestStaff = dCode === 'CSE' && i === 1;
      const idx = facultySpecs.length;
      facultySpecs.push({
        dept: dCode,
        email: isExistingTestStaff ? 'staff@campuscore.test' : `faculty.${dCode.toLowerCase()}.${i}@campuscore.test`,
        name: isExistingTestStaff
          ? 'Prof. Rohan Desai (Staff)'
          : `Prof. ${FIRST_NAMES[(idx + 3) % FIRST_NAMES.length]} ${LAST_NAMES[(idx + 2) % LAST_NAMES.length]}`,
        employeeId: `EMP-${dCode}-${String(i).padStart(3, '0')}`,
        designation: i === 1 ? 'Associate Professor' : 'Assistant Professor',
        slotIndex: i - 1
      });
    }
  }

  // 1. Departments
  const deptMap = await batchEnsure(
    Department,
    'departments',
    DEPARTMENTS_SPEC,
    (s) => s.code,
    (d) => d.code,
    tracker
  );

  // 2. Courses
  const coursePayloads = COURSES_SPEC.map((spec) => ({
    name: spec.name,
    code: spec.code,
    department: deptMap.get(spec.dept)._id,
    degreeType: spec.degreeType,
    durationYears: spec.durationYears,
    totalSemesters: spec.totalSemesters,
    description: `${spec.name} program`
  }));
  const courseMap = await batchEnsure(
    Course,
    'courses',
    coursePayloads,
    (s) => s.code,
    (d) => d.code,
    tracker
  );

  // 3. Batches
  const batchPayloads = BATCHES_SPEC.map((spec) => ({
    name: spec.name,
    course: courseMap.get(spec.course)._id,
    startYear: spec.startYear,
    endYear: spec.endYear,
    currentSemester: spec.currentSemester
  }));
  const batchMap = await batchEnsure(
    Batch,
    'batches',
    batchPayloads,
    (s) => `${s.course}:${s.name}`,
    (d) => `${d.course}:${d.name}`,
    tracker
  );
  const batchByKey = {};
  for (const spec of BATCHES_SPEC) {
    const cid = courseMap.get(spec.course)._id;
    batchByKey[spec.key] = batchMap.get(`${cid}:${spec.name}`);
  }

  // 4. Subjects
  const subjectPayloads = SUBJECTS_SPEC.map((spec) => {
    const course = courseMap.get(spec.course);
    return {
      name: spec.name,
      code: spec.code,
      department: course.department,
      course: course._id,
      semester: spec.semester,
      credits: spec.credits,
      type: spec.type,
      maxMarks: 100,
      passMarks: 30
    };
  });
  const subjectMap = await batchEnsure(
    Subject,
    'subjects',
    subjectPayloads,
    (s) => s.code,
    (d) => d.code,
    tracker
  );

  // Prepare student & parent specs before batch-ensuring all Users
  const studentPlanned = [];
  let stuCounter = 1;
  for (const secSpec of SECTIONS_SPEC) {
    const batch = batchByKey[secSpec.batchKey];
    const course = Array.from(courseMap.values()).find((c) => c._id.toString() === batch.course.toString());
    const deptCode = DEPARTMENTS_SPEC.find((d) => deptMap.get(d.code)._id.toString() === course.department.toString()).code;
    for (let sIdx = 1; sIdx <= secSpec.studentCount; sIdx++) {
      const isPrimaryTestStudent = secSpec.key === 'CSE5A' && sIdx === 1;
      const numStr = String(stuCounter).padStart(3, '0');
      studentPlanned.push({
        secKey: secSpec.key,
        batch,
        course,
        deptCode,
        semester: secSpec.semester,
        rollNumber: isPrimaryTestStudent ? '24CSE001' : `${String(batch.startYear).slice(-2)}${deptCode}${numStr}`,
        admissionNumber: isPrimaryTestStudent ? 'ADM2024001' : `ADM${batch.startYear}${numStr}`,
        email: isPrimaryTestStudent ? 'student@campuscore.test' : `stu.${deptCode.toLowerCase()}.${numStr}@campuscore.test`,
        name: isPrimaryTestStudent
          ? 'Ananya Iyer (Student)'
          : `${FIRST_NAMES[stuCounter % FIRST_NAMES.length]} ${LAST_NAMES[(stuCounter * 3) % LAST_NAMES.length]}`,
        idx: stuCounter
      });
      stuCounter += 1;
    }
  }

  const parentPlanned = [];
  for (let pIdx = 1; pIdx <= 88; pIdx++) {
    const isPrimary = pIdx === 1;
    parentPlanned.push({
      idx: pIdx,
      isPrimary,
      email: isPrimary ? 'parent@campuscore.test' : `par.${String(pIdx).padStart(3, '0')}@campuscore.test`,
      name: isPrimary
        ? 'Suresh Iyer (Parent)'
        : `${FIRST_NAMES[(pIdx + 7) % FIRST_NAMES.length]} ${LAST_NAMES[pIdx % LAST_NAMES.length]}`
    });
  }

  // 5. Batch Ensure All Users
  const allUserSpecs = [
    { name: 'Super Admin', email: 'superadmin@campuscore.test', role: 'super_admin', passwordHash, isActive: true },
    { name: 'College Admin', email: 'admin@campuscore.test', role: 'admin', passwordHash, isActive: true },
    ...hodSpecs.map((h) => ({ name: h.name, email: h.email, role: 'hod', passwordHash, isActive: true })),
    ...facultySpecs.map((f) => ({ name: f.name, email: f.email, role: 'staff', passwordHash, isActive: true })),
    ...studentPlanned.map((s) => ({ name: s.name, email: s.email, role: 'student', passwordHash, isActive: true })),
    ...parentPlanned.map((p) => ({ name: p.name, email: p.email, role: 'parent', passwordHash, isActive: true }))
  ];

  const userMap = await batchEnsure(
    User,
    'users',
    allUserSpecs,
    (u) => u.email.toLowerCase(),
    (u) => u.email.toLowerCase(),
    tracker
  );
  const superAdmin = userMap.get('superadmin@campuscore.test');
  const collegeAdmin = userMap.get('admin@campuscore.test');

  // 6. Batch Ensure Staff (5 HODs + 20 Faculty = 25 Staff)
  const staffPayloads = [
    ...hodSpecs.map((h) => {
      const dept = deptMap.get(h.dept);
      const deptSubjects = Array.from(subjectMap.values())
        .filter((s) => s.department.toString() === dept._id.toString())
        .slice(0, 2)
        .map((s) => s._id);
      return {
        user: userMap.get(h.email)._id,
        employeeId: h.employeeId,
        department: dept._id,
        designation: `Professor & HOD (${h.dept})`,
        qualification: h.qual,
        specialization: h.spec,
        phone: '9840001000',
        joiningDate: new Date('2018-06-15T00:00:00.000Z'),
        assignedSubjects: deptSubjects,
        employmentStatus: 'active'
      };
    }),
    ...facultySpecs.map((f, fIdx) => {
      const dept = deptMap.get(f.dept);
      const deptSubjects = Array.from(subjectMap.values()).filter(
        (s) => s.department.toString() === dept._id.toString()
      );
      const assigned = deptSubjects.filter((_, idx) => idx % 4 === f.slotIndex).map((s) => s._id);
      if (f.email === 'staff@campuscore.test') {
        for (const code of ['CS501', 'CS502', 'CS505']) {
          const sid = subjectMap.get(code)._id;
          if (!assigned.some((id) => id.toString() === sid.toString())) assigned.push(sid);
        }
      }
      return {
        user: userMap.get(f.email)._id,
        employeeId: f.employeeId,
        department: dept._id,
        designation: f.designation,
        qualification: 'M.E. / Ph.D.',
        specialization: `${f.dept} Core Systems`,
        phone: `98401${String(10000 + fIdx).slice(-5)}`,
        joiningDate: new Date('2021-07-01T00:00:00.000Z'),
        assignedSubjects: assigned,
        employmentStatus: 'active'
      };
    })
  ];

  const staffMap = await batchEnsure(
    Staff,
    'staff',
    staffPayloads,
    (s) => s.employeeId,
    (d) => d.employeeId,
    tracker
  );

  // Link HOD staffId on departments if missing
  for (const h of hodSpecs) {
    const dept = deptMap.get(h.dept);
    const hodStaff = staffMap.get(h.employeeId);
    if (!dept.hod || dept.hod.toString() !== hodStaff._id.toString()) {
      await Department.updateOne({ _id: dept._id }, { $set: { hod: hodStaff._id } });
    }
  }

  const deptFacultyPool = { CSE: [], ECE: [], MECH: [], IT: [], MBA: [] };
  for (const f of facultySpecs) {
    deptFacultyPool[f.dept].push({
      staff: staffMap.get(f.employeeId),
      user: userMap.get(f.email)
    });
  }
  const hodStaffByDept = {};
  for (const h of hodSpecs) {
    hodStaffByDept[h.dept] = {
      staff: staffMap.get(h.employeeId),
      user: userMap.get(h.email)
    };
  }

  // 7. Batch Ensure Sections (22 sections)
  const sectionPayloads = SECTIONS_SPEC.map((spec, idx) => {
    const batch = batchByKey[spec.batchKey];
    const course = Array.from(courseMap.values()).find((c) => c._id.toString() === batch.course.toString());
    const deptCode = DEPARTMENTS_SPEC.find((d) => deptMap.get(d.code)._id.toString() === course.department.toString()).code;
    const advisor = deptFacultyPool[deptCode][idx % deptFacultyPool[deptCode].length].staff;
    return {
      name: spec.name,
      department: course.department,
      course: course._id,
      batch: batch._id,
      semester: spec.semester,
      classAdvisor: advisor._id,
      capacity: 60,
      room: spec.room
    };
  });
  const sectionMap = await batchEnsure(
    Section,
    'sections',
    sectionPayloads,
    (s) => `${s.batch}:${s.semester}:${s.name}`,
    (d) => `${d.batch}:${d.semester}:${d.name}`,
    tracker
  );

  const sectionByKey = {};
  for (const spec of SECTIONS_SPEC) {
    const batch = batchByKey[spec.batchKey];
    const course = Array.from(courseMap.values()).find((c) => c._id.toString() === batch.course.toString());
    const deptCode = DEPARTMENTS_SPEC.find((d) => deptMap.get(d.code)._id.toString() === course.department.toString()).code;
    sectionByKey[spec.key] = {
      section: sectionMap.get(`${batch._id}:${spec.semester}:${spec.name}`),
      spec,
      deptCode,
      course,
      batch
    };
  }

  // 8. Batch Ensure Students (132 students)
  const studentPayloads = studentPlanned.map((s) => ({
    user: userMap.get(s.email)._id,
    rollNumber: s.rollNumber,
    admissionNumber: s.admissionNumber,
    department: s.course.department,
    course: s.course._id,
    batch: s.batch._id,
    section: sectionByKey[s.secKey].section._id,
    currentSemester: s.semester,
    dateOfBirth: new Date('2005-05-14T00:00:00.000Z'),
    gender: s.idx % 2 === 0 ? 'male' : 'female',
    phone: `97900${String(10000 + s.idx).slice(-5)}`,
    address: `${10 + s.idx} Campus Avenue, Academic City`,
    admissionDate: new Date(`${s.batch.startYear}-08-01T00:00:00.000Z`),
    academicStatus: 'active'
  }));
  const studentMap = await batchEnsure(
    Student,
    'students',
    studentPayloads,
    (s) => s.rollNumber,
    (d) => d.rollNumber,
    tracker
  );

  const allStudents = studentPlanned.map((s) => ({
    ...s,
    student: studentMap.get(s.rollNumber),
    user: userMap.get(s.email)
  }));
  const studentsBySectionKey = {};
  for (const s of allStudents) {
    if (!studentsBySectionKey[s.secKey]) studentsBySectionKey[s.secKey] = [];
    studentsBySectionKey[s.secKey].push(s);
  }

  // 9. Batch Ensure Parents (88 parents)
  const parentPayloads = parentPlanned.map((p) => {
    const user = userMap.get(p.email);
    const targetStudents = [];
    if (p.isPrimary) {
      const primaryStu = allStudents.find((s) => s.email === 'student@campuscore.test');
      const secondStu = studentsBySectionKey.CSE5A[1];
      if (primaryStu) targetStudents.push({ student: primaryStu.student._id, status: 'verified', isPrimary: true });
      if (secondStu) targetStudents.push({ student: secondStu.student._id, status: 'verified', isPrimary: false });
    } else {
      const s1 = allStudents[(p.idx - 1) % allStudents.length];
      targetStudents.push({
        student: s1.student._id,
        status: p.idx % 15 === 0 ? 'pending' : p.idx % 23 === 0 ? 'rejected' : 'verified',
        isPrimary: true
      });
      if (p.idx + 87 < allStudents.length) {
        const s2 = allStudents[p.idx + 87];
        targetStudents.push({ student: s2.student._id, status: 'verified', isPrimary: false });
      }
    }

    return {
      user: user._id,
      phone: `98840${String(10000 + p.idx).slice(-5)}`,
      occupation: p.idx % 3 === 0 ? 'Engineer' : p.idx % 3 === 1 ? 'Doctor' : 'Business',
      address: `${p.idx} Residency Enclave`,
      linkedStudents: targetStudents.map((t, idx) => ({
        student: t.student,
        relationship: idx % 2 === 0 ? 'father' : 'mother',
        verificationStatus: t.status,
        verifiedBy: t.status === 'verified' ? collegeAdmin._id : null,
        verifiedAt: t.status === 'verified' ? new Date() : null,
        remarks: t.status === 'verified' ? 'Verified during academic onboarding' : '',
        isPrimary: t.isPrimary
      }))
    };
  });
  await batchEnsure(
    Parent,
    'parents',
    parentPayloads,
    (p) => p.user.toString(),
    (d) => d.user.toString(),
    tracker
  );

  // 10. Batch Ensure Timetables (conflict-free)
  const existingTT = await Timetable.find({ academicYear: ACADEMIC_YEAR }).lean();
  const busyFacultySlot = new Set(existingTT.map((t) => `${t.dayOfWeek}:${t.periodNumber}:${t.faculty}`));
  const busyRoomSlot = new Set(existingTT.map((t) => `${t.dayOfWeek}:${t.periodNumber}:${(t.room || '').toLowerCase()}`));
  const existingTTKeys = new Set(existingTT.map((t) => `${t.section}:${t.dayOfWeek}:${t.periodNumber}`));

  const ttToInsert = [];
  for (const secInfo of Object.values(sectionByKey)) {
    const { section, spec, deptCode, course, batch } = secInfo;
    const secSubjects = Array.from(subjectMap.values()).filter(
      (sub) => sub.course.toString() === course._id.toString() && sub.semester === spec.semester
    );
    const facultyCandidates = deptFacultyPool[deptCode].map((f) => f.staff);

    for (let dayIdx = 0; dayIdx < DAYS.length; dayIdx++) {
      const dayOfWeek = DAYS[dayIdx];
      for (let pOffset = 0; pOffset < 3; pOffset++) {
        const periodSpec = PERIOD_TIMES[(dayIdx + pOffset) % PERIOD_TIMES.length];
        const subject = secSubjects[(dayIdx + pOffset) % secSubjects.length];
        if (!subject) continue;

        const ttKey = `${section._id}:${dayOfWeek}:${periodSpec.periodNumber}`;
        if (existingTTKeys.has(ttKey)) {
          tracker.addReused('timetables', 1);
          continue;
        }

        const preferred = facultyCandidates.filter((st) =>
          (st.assignedSubjects || []).some((sid) => sid.toString() === subject._id.toString())
        );
        const orderedFaculty = [...preferred, ...facultyCandidates, hodStaffByDept[deptCode].staff];

        let chosenFaculty = null;
        for (const cand of orderedFaculty) {
          const fKey = `${dayOfWeek}:${periodSpec.periodNumber}:${cand._id}`;
          if (!busyFacultySlot.has(fKey)) {
            chosenFaculty = cand;
            busyFacultySlot.add(fKey);
            break;
          }
        }
        if (!chosenFaculty) {
          tracker.addSkipped('timetables', 1);
          continue;
        }

        let roomName = section.room;
        if (busyRoomSlot.has(`${dayOfWeek}:${periodSpec.periodNumber}:${roomName.toLowerCase()}`)) {
          roomName = `${section.room}-ALT`;
        }
        busyRoomSlot.add(`${dayOfWeek}:${periodSpec.periodNumber}:${roomName.toLowerCase()}`);

        existingTTKeys.add(ttKey);
        ttToInsert.push({
          academicYear: ACADEMIC_YEAR,
          department: course.department,
          course: course._id,
          batch: batch._id,
          section: section._id,
          semester: spec.semester,
          dayOfWeek,
          periodNumber: periodSpec.periodNumber,
          startTime: periodSpec.startTime,
          endTime: periodSpec.endTime,
          subject: subject._id,
          faculty: chosenFaculty._id,
          room: roomName,
          isActive: true
        });
      }
    }
  }
  if (ttToInsert.length > 0) {
    const inserted = await Timetable.insertMany(ttToInsert, { ordered: true });
    tracker.addCreated('timetables', inserted.length);
  }

  // 11. Batch Ensure Attendance sessions
  const dayOffsets = [-18, -15, -12, -9, -6, -3];
  const existingAtt = await Attendance.find().select('section subject date periodNumber').lean();
  const existingAttKeys = new Set(
    existingAtt.map((a) => `${a.section}:${a.subject}:${new Date(a.date).toISOString()}:${a.periodNumber}`)
  );

  const attToInsert = [];
  for (const secInfo of Object.values(sectionByKey)) {
    const { section, spec, deptCode, course, batch } = secInfo;
    const secSubjects = Array.from(subjectMap.values()).filter(
      (sub) => sub.course.toString() === course._id.toString() && sub.semester === spec.semester
    );
    const secStudents = studentsBySectionKey[spec.key];
    const markerUser = deptFacultyPool[deptCode][0].user;

    for (let dIdx = 0; dIdx < dayOffsets.length; dIdx++) {
      const sessionDate = utcDay(dayOffsets[dIdx]);
      const subject = secSubjects[dIdx % secSubjects.length];
      if (!subject) continue;
      const periodNumber = (dIdx % 4) + 1;
      const attKey = `${section._id}:${subject._id}:${sessionDate.toISOString()}:${periodNumber}`;

      if (existingAttKeys.has(attKey)) {
        tracker.addReused('attendance', 1);
        continue;
      }

      const records = secStudents.map((stuEntry, stuPos) => {
        const isShortageStudent = stuPos % 4 === 1;
        let status = 'present';
        if (isShortageStudent) {
          status = dIdx < 3 ? 'absent' : dIdx === 3 ? 'late' : 'present';
        } else {
          if (dIdx === 2 && stuPos === 2) status = 'excused';
          else if (dIdx === 4 && stuPos === 0) status = 'late';
          else if (dIdx === 5 && stuPos === 3) status = 'absent';
        }
        return {
          student: stuEntry.student._id,
          status,
          remarks: status === 'excused' ? 'Medical leave approved' : ''
        };
      });

      const isLocked = dIdx < 3;
      existingAttKeys.add(attKey);
      attToInsert.push({
        date: sessionDate,
        department: course.department,
        course: course._id,
        batch: batch._id,
        section: section._id,
        subject: subject._id,
        periodNumber,
        markedBy: markerUser._id,
        isLocked,
        lockedBy: isLocked ? hodStaffByDept[deptCode].user._id : null,
        lockedAt: isLocked ? sessionDate : null,
        records
      });
    }
  }
  if (attToInsert.length > 0) {
    const inserted = await Attendance.insertMany(attToInsert, { ordered: true });
    tracker.addCreated('attendance', inserted.length);
  }

  // 12. Batch Ensure Examinations & Results
  const examConfigs = [
    { code: 'EX-CSE-S5-PUB', name: 'CSE Sem 5 End-Semester Compiled', batchKey: 'CSE-24', semester: 5, examType: 'semester_compiled', status: 'published', startOffset: -35, endOffset: -20, dept: 'CSE' },
    { code: 'EX-CSE-S7-ONG', name: 'CSE Sem 7 CIA 2 Assessment', batchKey: 'CSE-23', semester: 7, examType: 'cia2', status: 'ongoing', startOffset: -2, endOffset: 5, dept: 'CSE' },
    { code: 'EX-ECE-S5-PUB', name: 'ECE Sem 5 End-Semester Compiled', batchKey: 'ECE-24', semester: 5, examType: 'semester_compiled', status: 'published', startOffset: -34, endOffset: -19, dept: 'ECE' },
    { code: 'EX-ECE-S3-CMP', name: 'ECE Sem 3 Model Practical', batchKey: 'ECE-25', semester: 3, examType: 'model_practical', status: 'completed', startOffset: -5, endOffset: -1, dept: 'ECE' },
    { code: 'EX-MECH-S7-PUB', name: 'MECH Sem 7 End-Semester Compiled', batchKey: 'MECH-23', semester: 7, examType: 'semester_compiled', status: 'published', startOffset: -33, endOffset: -18, dept: 'MECH' },
    { code: 'EX-MECH-S5-SCH', name: 'MECH Sem 5 CIA 1', batchKey: 'MECH-24', semester: 5, examType: 'cia1', status: 'scheduled', startOffset: 7, endOffset: 12, dept: 'MECH' },
    { code: 'EX-IT-S5-PUB', name: 'IT Sem 5 End-Semester Compiled', batchKey: 'IT-24', semester: 5, examType: 'semester_compiled', status: 'published', startOffset: -32, endOffset: -17, dept: 'IT' },
    { code: 'EX-IT-S3-ONG', name: 'IT Sem 3 Main Practical', batchKey: 'IT-25', semester: 3, examType: 'main_practical', status: 'ongoing', startOffset: -1, endOffset: 4, dept: 'IT' },
    { code: 'EX-MBA-S3-PUB', name: 'MBA Sem 3 End-Semester Compiled', batchKey: 'MBA-25', semester: 3, examType: 'semester_compiled', status: 'published', startOffset: -30, endOffset: -16, dept: 'MBA' },
    { code: 'EX-MBA-S1-CMP', name: 'MBA Sem 1 End-Semester Evaluation', batchKey: 'MBA-25', semester: 1, examType: 'end_semester', status: 'completed', startOffset: -4, endOffset: 2, dept: 'MBA' }
  ];

  const examPayloads = examConfigs.map((cfg) => {
    const batch = batchByKey[cfg.batchKey];
    const course = Array.from(courseMap.values()).find((c) => c._id.toString() === batch.course.toString());
    const examSubjects = Array.from(subjectMap.values()).filter(
      (s) => s.course.toString() === course._id.toString() && s.semester === cfg.semester
    );
    const schedules = examSubjects.map((sub, idx) => {
      const paperCategory = resolvePaperCategory(sub.type);
      return {
        subject: sub._id,
        paperCategory,
        allowedAssessments: getAllowedAssessments(paperCategory),
        examDate: utcDay(cfg.startOffset + idx),
        startTime: '09:30',
        endTime: '12:30',
        room: `HALL-${cfg.dept}-${idx + 1}`,
        maxMarks: sub.maxMarks || 100,
        passMarks: sub.passMarks ?? 30
      };
    });
    return {
      name: cfg.name,
      code: cfg.code,
      examType: cfg.examType,
      academicYear: ACADEMIC_YEAR,
      department: course.department,
      course: course._id,
      batch: batch._id,
      semester: cfg.semester,
      startDate: utcDay(cfg.startOffset),
      endDate: utcDay(cfg.endOffset),
      status: cfg.status,
      requireInternalAssessmentPass: false,
      schedules,
      createdBy: hodStaffByDept[cfg.dept].user._id
    };
  });

  const examMap = await batchEnsure(
    Examination,
    'examinations',
    examPayloads,
    (e) => e.code,
    (d) => d.code,
    tracker
  );

  const existingResults = await Result.find().select('examination student').lean();
  const existingResultKeys = new Set(existingResults.map((r) => `${r.examination}:${r.student}`));

  const resultsToInsert = [];
  for (const cfg of examConfigs) {
    if (cfg.status === 'scheduled') continue;
    const exam = examMap.get(cfg.code);
    const batch = batchByKey[cfg.batchKey];
    const batchStudents = allStudents
      .filter((s) => s.batch._id.toString() === batch._id.toString() && s.semester === cfg.semester)
      .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber));

    const enteredByUser = deptFacultyPool[cfg.dept][0].user;
    const isPublishedExam = cfg.status === 'published';

    for (let stIdx = 0; stIdx < batchStudents.length; stIdx++) {
      const sEntry = batchStudents[stIdx];
      const rKey = `${exam._id}:${sEntry.student._id}`;
      if (existingResultKeys.has(rKey)) {
        tracker.addReused('results', 1);
        continue;
      }

      const subjectResults = [];
      for (let subIdx = 0; subIdx < exam.schedules.length; subIdx++) {
        const sched = exam.schedules[subIdx];
        const subDoc = Array.from(subjectMap.values()).find((s) => s._id.toString() === sched.subject.toString());

        const isUnpublishedIncomplete = !isPublishedExam && stIdx % 2 === 0 && subIdx === exam.schedules.length - 1;
        const isFailCase = stIdx > 0 && stIdx % 7 === 3 && subIdx === 0;
        const isAbsentCase = stIdx > 0 && stIdx % 9 === 5 && subIdx === 1;

        let rawAssessments = {};
        if (sched.paperCategory === 'practical') {
          if (isUnpublishedIncomplete) {
            rawAssessments = {
              modelPractical: { marks: 58.5, isAbsent: false, enteredBy: enteredByUser._id, updatedAt: new Date() }
            };
          } else if (isAbsentCase) {
            rawAssessments = {
              modelPractical: { marks: 52.0, isAbsent: false, enteredBy: enteredByUser._id, updatedAt: new Date() },
              mainPractical: { marks: 0, isAbsent: true, enteredBy: enteredByUser._id, updatedAt: new Date() }
            };
          } else if (isFailCase) {
            rawAssessments = {
              modelPractical: { marks: 40.5, isAbsent: false, enteredBy: enteredByUser._id, updatedAt: new Date() },
              mainPractical: { marks: 21.5, isAbsent: false, enteredBy: enteredByUser._id, updatedAt: new Date() }
            };
          } else {
            const base = 54 + ((stIdx * 3 + subIdx * 2) % 18) + (stIdx % 2 === 0 ? 0.5 : 0);
            rawAssessments = {
              modelPractical: { marks: Math.min(75, base), isAbsent: false, enteredBy: enteredByUser._id, updatedAt: new Date() },
              mainPractical: { marks: Math.min(75, base + 2), isAbsent: false, enteredBy: enteredByUser._id, updatedAt: new Date() }
            };
          }
        } else {
          if (isUnpublishedIncomplete) {
            rawAssessments = {
              cia1: { marks: 51.5, isAbsent: false, enteredBy: enteredByUser._id, updatedAt: new Date() },
              cia2: { marks: 55.0, isAbsent: false, enteredBy: enteredByUser._id, updatedAt: new Date() }
            };
          } else if (isAbsentCase) {
            rawAssessments = {
              cia1: { marks: 48.5, isAbsent: false, enteredBy: enteredByUser._id, updatedAt: new Date() },
              cia2: { marks: 50.0, isAbsent: false, enteredBy: enteredByUser._id, updatedAt: new Date() },
              endSemester: { marks: 0, isAbsent: true, enteredBy: enteredByUser._id, updatedAt: new Date() }
            };
          } else if (isFailCase) {
            rawAssessments = {
              cia1: { marks: 36.5, isAbsent: false, enteredBy: enteredByUser._id, updatedAt: new Date() },
              cia2: { marks: 38.0, isAbsent: false, enteredBy: enteredByUser._id, updatedAt: new Date() },
              endSemester: { marks: 22.5, isAbsent: false, enteredBy: enteredByUser._id, updatedAt: new Date() }
            };
          } else {
            const c1 = 46 + ((stIdx * 3 + subIdx * 5) % 24) + (subIdx % 2 === 0 ? 0.5 : 0);
            const c2 = 48 + ((stIdx * 5 + subIdx * 3) % 24) + (stIdx % 2 === 0 ? 0.5 : 0);
            const es = 45 + ((stIdx * 7 + subIdx * 4) % 27) + 0.5;
            rawAssessments = {
              cia1: { marks: Math.min(75, c1), isAbsent: false, enteredBy: enteredByUser._id, updatedAt: new Date() },
              cia2: { marks: Math.min(75, c2), isAbsent: false, enteredBy: enteredByUser._id, updatedAt: new Date() },
              endSemester: { marks: Math.min(75, es), isAbsent: false, enteredBy: enteredByUser._id, updatedAt: new Date() }
            };
          }
        }

        const calc = calculateSubjectResult({
          paperCategory: sched.paperCategory,
          credits: subDoc.credits,
          maxMarks: sched.maxMarks,
          passMarks: sched.passMarks,
          assessments: rawAssessments,
          requireInternalAssessmentPass: false
        });

        subjectResults.push({
          subject: subDoc._id,
          paperCategory: calc.paperCategory,
          credits: calc.credits,
          maxMarks: calc.maxMarks,
          passMarks: calc.passMarks,
          assessments: calc.assessments,
          internalMarks: calc.internalMarks,
          externalMarks: calc.externalMarks,
          totalMarks: calc.totalMarks,
          percentage: calc.percentage,
          grade: calc.grade,
          gradePoint: calc.gradePoint,
          subjectStatus: calc.subjectStatus,
          auditHistory: []
        });
      }

      const compiled = compileExamResult(subjectResults, exam.schedules.length);
      existingResultKeys.add(rKey);
      resultsToInsert.push({
        examination: exam._id,
        student: sEntry.student._id,
        department: sEntry.student.department,
        course: sEntry.student.course,
        batch: sEntry.student.batch,
        section: sEntry.student.section,
        semester: exam.semester,
        subjectResults,
        ...compiled,
        isPublished: isPublishedExam,
        publishedAt: isPublishedExam ? utcDay(cfg.endOffset + 3) : null,
        publishedBy: isPublishedExam ? hodStaffByDept[cfg.dept].user._id : null
      });
    }
  }
  if (resultsToInsert.length > 0) {
    const inserted = await Result.insertMany(resultsToInsert, { ordered: true });
    tracker.addCreated('results', inserted.length);
  }

  // 13. Batch Ensure Academic Calendar Events
  const calendarSpecs = [
    { title: 'Odd Semester Commencement', eventType: 'academic', startOffset: -60, endOffset: -60, dept: null },
    { title: 'CIA 1 Examination Window', eventType: 'exam', startOffset: -40, endOffset: -35, dept: null },
    { title: 'Founders Day & Tech Symposium', eventType: 'event', startOffset: -10, endOffset: -9, dept: null },
    { title: 'Republic Day Holiday', eventType: 'holiday', startOffset: 5, endOffset: 5, dept: null },
    { title: 'CIA 2 Marks Submission Deadline', eventType: 'deadline', startOffset: 8, endOffset: 8, dept: null },
    { title: 'Model Practical Examination Window', eventType: 'exam', startOffset: 12, endOffset: 17, dept: null },
    { title: 'End-Semester Theory Examination Window', eventType: 'exam', startOffset: 24, endOffset: 38, dept: null },
    { title: 'Annual Convocation & Graduation Day', eventType: 'event', startOffset: 45, endOffset: 45, dept: null },
    { title: 'CSE Hackathon 2026', eventType: 'event', startOffset: 6, endOffset: 7, dept: 'CSE' },
    { title: 'ECE VLSI Industry Workshop', eventType: 'academic', startOffset: 10, endOffset: 11, dept: 'ECE' },
    { title: 'MECH Robotics Expo', eventType: 'event', startOffset: 14, endOffset: 15, dept: 'MECH' },
    { title: 'IT Cloud Security Bootcamp', eventType: 'academic', startOffset: 18, endOffset: 19, dept: 'IT' },
    { title: 'MBA Case Study Conclave', eventType: 'event', startOffset: 20, endOffset: 21, dept: 'MBA' }
  ];

  const calendarPayloads = calendarSpecs.map((ev) => ({
    title: ev.title,
    description: `${ev.title} (${ACADEMIC_YEAR})`,
    eventType: ev.eventType,
    startDate: utcDay(ev.startOffset),
    endDate: utcDay(ev.endOffset),
    academicYear: ACADEMIC_YEAR,
    department: ev.dept ? deptMap.get(ev.dept)._id : null,
    isAllDay: true,
    createdBy: superAdmin._id
  }));

  await batchEnsure(
    AcademicEvent,
    'academicCalendar',
    calendarPayloads,
    (e) => `${e.academicYear}:${e.department || 'null'}:${e.title}`,
    (d) => `${d.academicYear}:${d.department || 'null'}:${d.title}`,
    tracker
  );

  // Final collection counts
  const counts = {
    users: await User.countDocuments(),
    departments: await Department.countDocuments(),
    courses: await Course.countDocuments(),
    batches: await Batch.countDocuments(),
    subjects: await Subject.countDocuments(),
    sections: await Section.countDocuments(),
    staff: await Staff.countDocuments(),
    students: await Student.countDocuments(),
    parents: await Parent.countDocuments(),
    timetables: await Timetable.countDocuments(),
    attendance: await Attendance.countDocuments(),
    examinations: await Examination.countDocuments(),
    results: await Result.countDocuments(),
    academicCalendar: await AcademicEvent.countDocuments()
  };

  console.log('=== PHASE 2 SEEDER SUMMARY ===');
  console.log(JSON.stringify({ operations: tracker.summary(), collectionTotals: counts }, null, 2));
}

runSeed()
  .catch((err) => {
    console.error('Phase 2 seed failed:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
