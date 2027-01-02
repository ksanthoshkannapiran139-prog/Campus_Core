import crypto from 'crypto';
import fs from 'fs/promises';
import { createReadStream } from 'fs';
import path from 'path';
import { AppError } from '../utils/appError.js';

const SAFE_STORAGE_KEY_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9/_.-]{0,250}$/;
const PUBLIC_STATIC_SEGMENT_REGEX = /(^|[\\/])(Client|public|dist)([\\/]|$)/i;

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
      'LOCAL_STORAGE_DIR must be explicitly configured when using local storage in production',
      500,
      'STORAGE_CONFIG_ERROR'
    );
  }

  const target = configuredDir || path.join(process.cwd(), 'storage', 'private');
  return assertPrivateStorageRoot(target);
}

export function resolveSafeStoragePath(storageKey, rootDir = resolveLocalStorageRoot()) {
  if (
    typeof storageKey !== 'string' ||
    !SAFE_STORAGE_KEY_REGEX.test(storageKey) ||
    storageKey.includes('..') ||
    storageKey.includes('\\')
  ) {
    throw new AppError('Invalid document storage key', 400, 'INVALID_STORAGE_KEY');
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

export function generateServerStorageKey({ category, extension }) {
  const now = new Date();
  const monthDir = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const cleanCategory = String(category || 'general').replace(/[^a-z0-9_]/gi, '_');
  const cleanExt = String(extension || 'bin').replace(/[^a-z0-9]/gi, '').toLowerCase();
  return `documents/${cleanCategory}/${monthDir}/${crypto.randomUUID()}.${cleanExt}`;
}
