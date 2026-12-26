import { apiClient } from './apiClient.js';

function cleanParams(params = {}) {
  return Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null)
  );
}

function parseFilenameFromHeader(headerValue, fallback = 'document') {
  if (!headerValue) return fallback;
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(headerValue);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1]);
    } catch {
      return utf8Match[1];
    }
  }
  const plainMatch = /filename="([^"]+)"/i.exec(headerValue);
  return plainMatch?.[1] || fallback;
}

export const filesApi = {
  list: async (params = {}) => {
    const response = await apiClient.get('/files', { params: cleanParams(params) });
    return {
      items: response.data.data.files || [],
      meta: response.data.meta || { total: 0, page: 1, limit: 20, totalPages: 1 }
    };
  },
  upload: async (formData, onProgress) => {
    const response = await apiClient.post('/files', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (event) => {
        if (!onProgress) return;
        const total = event.total || 0;
        const pct = total > 0 ? Math.min(100, Math.round((event.loaded * 100) / total)) : 0;
        onProgress(pct);
      }
    });
    return response.data.data.file;
  },
  download: async (id, fallbackName = 'document') => {
    const response = await apiClient.get(`/files/${id}/download`, {
      responseType: 'blob'
    });
    const filename = parseFilenameFromHeader(
      response.headers?.['content-disposition'],
      fallbackName
    );
    return { blob: response.data, filename };
  },
  remove: async (id) => {
    const response = await apiClient.delete(`/files/${id}`);
    return response.data.data;
  }
};
