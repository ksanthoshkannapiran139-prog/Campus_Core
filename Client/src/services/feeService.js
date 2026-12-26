import { apiClient } from './apiClient.js';

function cleanParams(params = {}) {
  return Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null)
  );
}

export const feesApi = {
  listCategories: async (params = {}) => {
    const response = await apiClient.get('/fees/categories', { params: cleanParams(params) });
    return response.data.data.categories || [];
  },
  createCategory: async (payload) => {
    const response = await apiClient.post('/fees/categories', payload);
    return response.data.data.category;
  },
  updateCategory: async (id, payload) => {
    const response = await apiClient.patch(`/fees/categories/${id}`, payload);
    return response.data.data.category;
  },
  listStructures: async (params = {}) => {
    const response = await apiClient.get('/fees/structures', { params: cleanParams(params) });
    return {
      items: response.data.data.structures || [],
      meta: response.data.meta || { total: 0, page: 1, limit: 20, totalPages: 1 }
    };
  },
  createStructure: async (payload) => {
    const response = await apiClient.post('/fees/structures', payload);
    return response.data.data.structure;
  },
  updateStructure: async (id, payload) => {
    const response = await apiClient.patch(`/fees/structures/${id}`, payload);
    return response.data.data.structure;
  },
  listInvoices: async (params = {}) => {
    const response = await apiClient.get('/fees/invoices', { params: cleanParams(params) });
    return {
      items: response.data.data.invoices || [],
      meta: response.data.meta || { total: 0, page: 1, limit: 20, totalPages: 1 }
    };
  },
  listMyInvoices: async (params = {}) => {
    const response = await apiClient.get('/fees/invoices/my', { params: cleanParams(params) });
    return {
      items: response.data.data.invoices || [],
      meta: response.data.meta || { total: 0, page: 1, limit: 20, totalPages: 1 }
    };
  },
  getInvoice: async (id) => {
    const response = await apiClient.get(`/fees/invoices/${id}`);
    return response.data.data.invoice;
  },
  createInvoice: async (payload) => {
    const response = await apiClient.post('/fees/invoices', payload);
    return response.data.data.invoice;
  },
  bulkCreateInvoices: async (payload) => {
    const response = await apiClient.post('/fees/invoices/bulk', payload);
    return response.data.data;
  },
  applyWaiver: async (invoiceId, payload) => {
    const response = await apiClient.post(`/fees/invoices/${invoiceId}/waivers`, payload);
    return response.data.data.invoice;
  },
  cancelInvoice: async (invoiceId, payload = {}) => {
    const response = await apiClient.patch(`/fees/invoices/${invoiceId}/cancel`, payload);
    return response.data.data.invoice;
  },
  syncOverdue: async () => {
    const response = await apiClient.post('/fees/invoices/sync-overdue');
    return response.data.data;
  },
  getSummary: async (params = {}) => {
    const response = await apiClient.get('/fees/summary', { params: cleanParams(params) });
    return response.data.data.summary;
  }
};
