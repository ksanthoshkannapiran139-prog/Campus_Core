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

export const timetablesApi = {
  list: async (params = {}) => {
    const response = await apiClient.get('/timetables', { params: cleanParams(params) });
    return {
      items: response.data.data.timetables || [],
      meta: response.data.meta || { total: 0, page: 1, limit: 20, totalPages: 1 }
    };
  },
  getMy: async (params = {}) => {
    const response = await apiClient.get('/timetables/my', { params: cleanParams(params) });
    return {
      items: response.data.data.timetables || [],
      meta: response.data.meta || { total: 0, page: 1, limit: 20, totalPages: 1 }
    };
  },
  create: async (payload) => {
    const response = await apiClient.post('/timetables', payload);
    return response.data.data.timetable;
  },
  update: async (id, payload) => {
    const response = await apiClient.patch(`/timetables/${id}`, payload);
    return response.data.data.timetable;
  },
  remove: async (id) => {
    await apiClient.delete(`/timetables/${id}`);
  }
};

export const attendanceApi = {
  list: async (params = {}) => {
    const response = await apiClient.get('/attendance', { params: cleanParams(params) });
    return {
      items: response.data.data.attendance || [],
      meta: response.data.meta || { total: 0, page: 1, limit: 20, totalPages: 1 }
    };
  },
  summary: async (params = {}) => {
    const response = await apiClient.get('/attendance/summary', { params: cleanParams(params) });
    return response.data.data;
  },
  create: async (payload) => {
    const response = await apiClient.post('/attendance', payload);
    return response.data.data.attendance;
  },
  update: async (id, payload) => {
    const response = await apiClient.patch(`/attendance/${id}`, payload);
    return response.data.data.attendance;
  },
  setLock: async (id, isLocked) => {
    const response = await apiClient.patch(`/attendance/${id}/lock`, { isLocked });
    return response.data.data.attendance;
  }
};

export const examinationsApi = {
  list: async (params = {}) => {
    const response = await apiClient.get('/examinations', { params: cleanParams(params) });
    return {
      items: response.data.data.examinations || [],
      meta: response.data.meta || { total: 0, page: 1, limit: 20, totalPages: 1 }
    };
  },
  getById: async (id) => {
    const response = await apiClient.get(`/examinations/${id}`);
    return response.data.data.examination;
  },
  create: async (payload) => {
    const response = await apiClient.post('/examinations', payload);
    return response.data.data.examination;
  },
  update: async (id, payload) => {
    const response = await apiClient.patch(`/examinations/${id}`, payload);
    return response.data.data.examination;
  },
  remove: async (id) => {
    await apiClient.delete(`/examinations/${id}`);
  }
};

function buildMarksFormData({ file, examinationId, subjectId, sectionId, assessmentType, confirmOverwrite }) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('examinationId', examinationId);
  formData.append('subjectId', subjectId);
  if (sectionId) {
    formData.append('sectionId', sectionId);
  }
  formData.append('assessmentType', assessmentType);
  if (confirmOverwrite !== undefined) {
    formData.append('confirmOverwrite', String(Boolean(confirmOverwrite)));
  }
  return formData;
}

export const resultsApi = {
  list: async (params = {}) => {
    const response = await apiClient.get('/results', { params: cleanParams(params) });
    return {
      items: response.data.data.results || [],
      meta: response.data.meta || { total: 0, page: 1, limit: 20, totalPages: 1 }
    };
  },
  getMe: async (params = {}) => {
    const response = await apiClient.get('/results/me', { params: cleanParams(params) });
    return {
      items: response.data.data.results || [],
      meta: response.data.meta || { total: 0, page: 1, limit: 20, totalPages: 1 }
    };
  },
  enterMarks: async (payload) => {
    const cleaned = { ...payload };
    if (!cleaned.section) delete cleaned.section;
    const response = await apiClient.post('/results/marks', cleaned);
    return response.data.data;
  },
  downloadTemplate: async ({ examinationId, subjectId, sectionId, assessmentType }) => {
    const response = await apiClient.get('/results/marks/template', {
      params: cleanParams({ examinationId, subjectId, sectionId, assessmentType }),
      responseType: 'blob'
    });
    return response.data;
  },
  previewExcelImport: async (params) => {
    const formData = buildMarksFormData(params);
    const response = await apiClient.post('/results/marks/import/preview', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
    return response.data.data;
  },
  confirmExcelImport: async (params) => {
    const formData = buildMarksFormData(params);
    const response = await apiClient.post('/results/marks/import/confirm', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
    return response.data.data;
  },
  publishExam: async (examId) => {
    const response = await apiClient.patch(`/results/examinations/${examId}/publish`);
    return response.data.data;
  }
};

export const calendarApi = {
  list: async (params = {}) => {
    const response = await apiClient.get('/calendar', { params: cleanParams(params) });
    return {
      items: response.data.data.events || [],
      meta: response.data.meta || { total: 0, page: 1, limit: 20, totalPages: 1 }
    };
  },
  create: async (payload) => {
    const response = await apiClient.post('/calendar', payload);
    return response.data.data.event;
  },
  update: async (id, payload) => {
    const response = await apiClient.patch(`/calendar/${id}`, payload);
    return response.data.data.event;
  },
  remove: async (id) => {
    await apiClient.delete(`/calendar/${id}`);
  }
};
