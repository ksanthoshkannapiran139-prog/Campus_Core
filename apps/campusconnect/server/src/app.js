import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import mongoose from 'mongoose';
import authRoutes from './routes/authRoutes.js';
import callRoutes from './routes/callRoutes.js';
import conversationRoutes from './routes/conversationRoutes.js';
import fileRoutes from './routes/fileRoutes.js';
import messageRoutes from './routes/messageRoutes.js';
import { errorHandler, notFoundHandler } from './middleware/errorMiddleware.js';

const DB_STATES = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting'
};

const LOCALHOST_DEV_ORIGIN_REGEX = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;

export function buildCorsOriginValidator() {
  const configured = (process.env.CLIENT_URL || 'http://localhost:5174,http://localhost:5173')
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
  const corsOriginValidator = buildCorsOriginValidator();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: corsOriginValidator, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', (req, res) => {
    const readyState = mongoose.connection.readyState;
    const isHealthy = readyState === 1;
    res.status(isHealthy ? 200 : 503).json({
      success: isHealthy,
      service: 'campusconnect',
      status: isHealthy ? 'healthy' : 'unhealthy',
      database: DB_STATES[readyState] || 'disconnected'
    });
  });

  app.use(
    '/api/auth',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 120,
      standardHeaders: 'draft-7',
      legacyHeaders: false
    }),
    authRoutes
  );

  app.use(
    '/api',
    rateLimit({
      windowMs: 60 * 1000,
      limit: 300,
      standardHeaders: 'draft-7',
      legacyHeaders: false
    })
  );

  app.use('/api/conversations', conversationRoutes);
  app.use('/api/messages', messageRoutes);
  app.use('/api/files', fileRoutes);
  app.use('/api/calls', callRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return { app, corsOriginValidator };
}
