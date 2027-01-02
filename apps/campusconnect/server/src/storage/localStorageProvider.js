import crypto from 'crypto';
import fs from 'fs/promises';
import { createReadStream } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { AppError } from '../utils/appError.js';

const SERVER_ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));

const SAFE_STORAGE_KEY_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9/_.-]{0,250}$/;
const PUBLIC_STATIC_SEGMENT_REGEX = /(^|[\\/])(Client|client|public|dist)([\\/]|$)/i;

export function assertPrivateStorageRoot(rootDir) {
  const resolved = path.resolve(rootDir);
  if (PUBLIC_STATIC_SEGMENT_REGEX.test(resolved)) {
    throw new AppError(
      'LOCAL_STORAGE_DIR must resolve outside public static or frontend directories',
      500,
      'STORAGE_CONFIG_ERROR'
    );
  }
  return resolved;
}

export function resolveLocalStorageRoot() {
  const configuredDir = process.env.LOCAL_STORAGE_DIR?.trim();
  if (process.env.NODE_ENV === 'production' && !configuredDir) {
    throw new AppError(
      'LOCAL_STORAGE_DIR must be explicitly configured in production',
      500,
      'STORAGE_CONFIG_ERROR'
    );
  }

  const target = configuredDir
    ? (path.isAbsolute(configuredDir) ? configuredDir : path.resolve(SERVER_ROOT, configuredDir))
    : path.join(SERVER_ROOT, 'storage', 'private');
  return assertPrivateStorageRoot(target);
}

export function resolveSafeStoragePath(storageKey, rootDir = resolveLocalStorageRoot()) {
  if (
    typeof storageKey !== 'string' ||
    !SAFE_STORAGE_KEY_REGEX.test(storageKey) ||
    storageKey.includes('..') ||
    storageKey.includes('\\')
  ) {
    throw new AppError('Invalid attachment storage key', 400, 'INVALID_STORAGE_KEY');
  }

  const normalizedRoot = path.resolve(rootDir);
  const resolvedPath = path.resolve(normalizedRoot, storageKey);
  if (resolvedPath !== normalizedRoot && !resolvedPath.startsWith(`${normalizedRoot}${path.sep}`)) {
    throw new AppError('Storage path traversal is not permitted', 400, 'INVALID_STORAGE_KEY');
  }

  return resolvedPath;
}

export function createLocalStorageProvider(customRootDir) {
  const getRoot = () => (customRootDir ? path.resolve(customRootDir) : resolveLocalStorageRoot());

  return {
    providerName: 'local',

    async saveFile({ buffer, storageKey }) {
      const targetPath = resolveSafeStoragePath(storageKey, getRoot());
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, buffer, { flag: 'wx' });
      return {
        storageProvider: 'local',
        storageKey
      };
    },

    async readFileStream({ storageKey }) {
      const targetPath = resolveSafeStoragePath(storageKey, getRoot());
      await fs.access(targetPath);
      return createReadStream(targetPath);
    },

    async deleteFile({ storageKey }) {
      const targetPath = resolveSafeStoragePath(storageKey, getRoot());
      try {
        await fs.unlink(targetPath);
      } catch (error) {
        if (error?.code !== 'ENOENT') {
          throw error;
        }
      }
    }
  };
}

export function generateServerStorageKey({ conversationId, extension }) {
  const now = new Date();
  const monthDir = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const cleanConv = String(conversationId || 'shared').replace(/[^a-z0-9_-]/gi, '');
  const cleanExt = String(extension || 'bin').replace(/[^a-z0-9]/gi, '').toLowerCase();
  return `attachments/${cleanConv}/${monthDir}/${crypto.randomUUID()}.${cleanExt}`;
}
