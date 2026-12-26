import { apiClient } from './apiClient.js';

function cleanParams(params = {}) {
  const cleaned = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

function createResourceApi(basePath, listKey, itemKey) {
  return {
    list: async (params = {}) => {
      const response = await apiClient.get(basePath, { params: cleanParams(params) });
      return {
        items: response.data.data[listKey] || [],
        meta: response.data.meta || { total: 0, page: 1, limit: 20, totalPages: 1 }
      };
    },
    getById: async (id) => {
      const response = await apiClient.get(`${basePath}/${id}`);
      return response.data.data[itemKey];
    },
    create: async (payload) => {
      const response = await apiClient.post(basePath, payload);
      return response.data.data[itemKey];
    },
    update: async (id, payload) => {
      const response = await apiClient.patch(`${basePath}/${id}`, payload);
      return response.data.data[itemKey];
    },
    remove: async (id) => {
      await apiClient.delete(`${basePath}/${id}`);
    }
  };
}

export const departmentsApi = createResourceApi('/departments', 'departments', 'department');
export const coursesApi = createResourceApi('/courses', 'courses', 'course');
export const batchesApi = createResourceApi('/batches', 'batches', 'batch');
export const subjectsApi = createResourceApi('/subjects', 'subjects', 'subject');
export const sectionsApi = createResourceApi('/sections', 'sections', 'section');

export const staffApi = {
  ...createResourceApi('/staff', 'staff', 'staff'),
  getMe: async () => {
    const response = await apiClient.get('/staff/me');
    return response.data.data.staff;
  },
  exportCsv: async (params = {}) => {
    const response = await apiClient.get('/staff/export', {
      params: cleanParams(params),
      responseType: 'blob'
    });
    return response.data;
  },
  importCsv: async (csv) => {
    const response = await apiClient.post('/staff/import', { csv });
    return response.data.data;
  }
};

export const studentsApi = {
  ...createResourceApi('/students', 'students', 'student'),
  getMe: async () => {
    const response = await apiClient.get('/students/me');
    return response.data.data.student;
  },
  exportCsv: async (params = {}) => {
    const response = await apiClient.get('/students/export', {
      params: cleanParams(params),
      responseType: 'blob'
    });
    return response.data;
  },
  importCsv: async (csv) => {
    const response = await apiClient.post('/students/import', { csv });
    return response.data.data;
  },
  downloadImportTemplate: async () => {
    const response = await apiClient.get('/students/import/template', {
      responseType: 'blob'
    });
    return response.data;
  },
  previewExcelImport: async (file) => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await apiClient.post('/students/import/preview', formData);
    return response.data.data;
  },
  confirmExcelImport: async (file) => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await apiClient.post('/students/import/confirm', formData);
    return response.data.data;
  }
};

export const parentsApi = {
  ...createResourceApi('/parents', 'parents', 'parent'),
  getMyStudents: async () => {
    const response = await apiClient.get('/parents/me/students');
    return response.data.data.students || [];
  },
  addMapping: async (parentId, payload) => {
    const response = await apiClient.post(`/parents/${parentId}/mappings`, payload);
    return response.data.data.parent;
  },
  verifyMapping: async (parentId, mappingId, payload) => {
    const response = await apiClient.patch(
      `/parents/${parentId}/mappings/${mappingId}/verify`,
      payload
    );
    return response.data.data.parent;
  },
  downloadImportTemplate: async () => {
    const response = await apiClient.get('/parents/import/template', {
      responseType: 'blob'
    });
    return response.data;
  },
  previewExcelImport: async (file) => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await apiClient.post('/parents/import/preview', formData);
    return response.data.data;
  },
  confirmExcelImport: async (file) => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await apiClient.post('/parents/import/confirm', formData);
    return response.data.data;
  }
};

export function triggerCsvDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
