import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import mongoose from 'mongoose';
import academicCalendarRoutes from './routes/academicCalendarRoutes.js';
import attendanceRoutes from './routes/attendanceRoutes.js';
import auditRoutes from './routes/auditRoutes.js';
import authRoutes from './routes/authRoutes.js';
import batchRoutes from './routes/batchRoutes.js';
import courseRoutes from './routes/courseRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import departmentRoutes from './routes/departmentRoutes.js';
import examinationRoutes from './routes/examinationRoutes.js';
import feeRoutes from './routes/feeRoutes.js';
import fileRoutes from './routes/fileRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import parentRoutes from './routes/parentRoutes.js';
import resultRoutes from './routes/resultRoutes.js';
import searchRoutes from './routes/searchRoutes.js';
import sectionRoutes from './routes/sectionRoutes.js';
import staffRoutes from './routes/staffRoutes.js';
import studentRoutes from './routes/studentRoutes.js';
import subjectRoutes from './routes/subjectRoutes.js';
import timetableRoutes from './routes/timetableRoutes.js';
import userRoutes from './routes/userRoutes.js';
import { errorHandler, notFoundHandler } from './middleware/errorMiddleware.js';

const DB_STATES = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting'
};

const LOCALHOST_DEV_ORIGIN_REGEX = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;

function buildCorsOriginValidator() {
  const configured = (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const allowLocalDev = process.env.NODE_ENV !== 'production';

  return (origin, callback) => {
    if (
      !origin ||
      configured.includes(origin) ||
      (allowLocalDev && LOCALHOST_DEV_ORIGIN_REGEX.test(origin))
    ) {
      return callback(null, true);
    }
    return callback(null, false);
  };
}

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({
    origin: buildCorsOriginValidator(),
    credentials: true
  }));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', (req, res) => {
    const readyState = mongoose.connection.readyState;
    const isHealthy = readyState === 1;

    res.status(isHealthy ? 200 : 503).json({
      success: isHealthy,
      status: isHealthy ? 'healthy' : 'unhealthy',
      database: DB_STATES[readyState] || 'disconnected'
    });
  });

  app.use('/api/auth', rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: 'draft-7',
    legacyHeaders: false
  }), authRoutes);

  app.use('/api/departments', departmentRoutes);
  app.use('/api/courses', courseRoutes);
  app.use('/api/batches', batchRoutes);
  app.use('/api/subjects', subjectRoutes);
  app.use('/api/sections', sectionRoutes);
  app.use('/api/staff', staffRoutes);
  app.use('/api/students', studentRoutes);
  app.use('/api/parents', parentRoutes);
  app.use('/api/timetables', timetableRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api/examinations', examinationRoutes);
  app.use('/api/results', resultRoutes);
  app.use('/api/calendar', academicCalendarRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/audit-logs', auditRoutes);
  app.use('/api/fees', feeRoutes);
  app.use('/api/search', searchRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/files', fileRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
