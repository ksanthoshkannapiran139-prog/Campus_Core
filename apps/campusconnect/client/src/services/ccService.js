import { apiClient } from './apiClient.js';

export const ccAuthApi = {
  async exchangeHandoff(handoffCode) {
    const res = await apiClient.post('/auth/exchange', { handoffCode }, { _skipAuthRefresh: true });
    return res.data.data;
  },
  async exchangeBearer(bearerToken) {
    const res = await apiClient.post(
      '/auth/exchange',
      {},
      {
        _skipAuthRefresh: true,
        headers: { Authorization: `Bearer ${bearerToken}` }
      }
    );
    return res.data.data;
  },
  async refreshSession() {
    const res = await apiClient.post('/auth/refresh', {}, { _skipAuthRefresh: true });
    return res.data.data;
  },
  async logout() {
    await apiClient.post('/auth/logout', {}, { _skipAuthRefresh: true });
  },
  async getMe() {
    const res = await apiClient.get('/auth/me');
    return res.data.data;
  },
  async updatePreferences(payload) {
    const res = await apiClient.patch('/auth/preferences', payload);
    return res.data.data.preferences;
  }
};

export const ccConversationsApi = {
  async searchUsers(params = {}) {
    const res = await apiClient.get('/conversations/users/search', { params });
    return res.data.data.users || [];
  },
  async list(params = {}) {
    const res = await apiClient.get('/conversations', { params });
    return { items: res.data.data.conversations || [], meta: res.data.meta };
  },
  async getById(id) {
    const res = await apiClient.get(`/conversations/${id}`);
    return res.data.data;
  },
  async createDirect(targetUserId) {
    const res = await apiClient.post('/conversations/direct', { targetUserId });
    return res.data.data;
  },
  async createGroup(payload) {
    const res = await apiClient.post('/conversations/groups', payload);
    return res.data.data;
  },
  async updateGroup(id, payload) {
    const res = await apiClient.patch(`/conversations/${id}`, payload);
    return res.data.data;
  },
  async addMembers(id, memberIds) {
    const res = await apiClient.post(`/conversations/${id}/members`, { memberIds });
    return res.data.data;
  },
  async removeMember(id, userId) {
    const res = await apiClient.delete(`/conversations/${id}/members/${userId}`);
    return res.data.data;
  },
  async updateMemberRole(id, userId, role) {
    const res = await apiClient.patch(`/conversations/${id}/members/${userId}/role`, { role });
    return res.data.data;
  },
  async leaveGroup(id) {
    const res = await apiClient.post(`/conversations/${id}/leave`);
    return res.data.data;
  },
  async updateSettings(id, payload) {
    const res = await apiClient.patch(`/conversations/${id}/settings`, payload);
    return res.data.data;
  }
};

export const ccMessagesApi = {
  async list(conversationId, params = {}) {
    const res = await apiClient.get(`/conversations/${conversationId}/messages`, { params });
    return { items: res.data.data.messages || [], meta: res.data.meta };
  },
  async send(conversationId, payload) {
    const res = await apiClient.post(`/conversations/${conversationId}/messages`, payload);
    return res.data.data.message;
  },
  async markRead(conversationId, lastReadMessageId = null) {
    const res = await apiClient.post(`/conversations/${conversationId}/read`, {
      ...(lastReadMessageId ? { lastReadMessageId } : {})
    });
    return res.data.data;
  },
  async markDelivered(messageId) {
    const res = await apiClient.post(`/messages/${messageId}/delivered`);
    return res.data.data;
  },
  async edit(messageId, text) {
    const res = await apiClient.patch(`/messages/${messageId}`, { text });
    return res.data.data.message;
  },
  async remove(messageId) {
    const res = await apiClient.delete(`/messages/${messageId}`);
    return res.data.data;
  }
};

export const ccFilesApi = {
  async upload(conversationId, file, onProgress) {
    const form = new FormData();
    form.append('file', file);
    const res = await apiClient.post(`/conversations/${conversationId}/attachments`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (evt) => {
        if (evt.total && typeof onProgress === 'function') {
          onProgress(Math.round((evt.loaded / evt.total) * 100));
        }
      }
    });
    return res.data.data.attachment;
  },
  async list(conversationId, params = {}) {
    const res = await apiClient.get(`/conversations/${conversationId}/attachments`, { params });
    return { items: res.data.data.attachments || [], meta: res.data.meta };
  },
  async download(attachmentId, fallbackFilename = 'attachment') {
    const res = await apiClient.get(`/files/${attachmentId}/download`, {
      responseType: 'blob'
    });
    const disposition = res.headers['content-disposition'] || '';
    const match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
    const filename = match ? decodeURIComponent(match[1]) : fallbackFilename;
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const url = URL.createObjectURL(res.data);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    return { filename };
  }
};

export const ccCallsApi = {
  async getIceServers() {
    const res = await apiClient.get('/calls/ice-servers');
    return res.data.data;
  },
  async list(params = {}) {
    const res = await apiClient.get('/calls', { params });
    return { items: res.data.data.calls || [], meta: res.data.meta };
  },
  async create(conversationId, callType = 'audio') {
    const res = await apiClient.post('/calls', { conversationId, callType });
    return res.data.data.callSession;
  },
  async accept(callId) {
    const res = await apiClient.post(`/calls/${callId}/accept`);
    return res.data.data.callSession;
  },
  async reject(callId) {
    const res = await apiClient.post(`/calls/${callId}/reject`);
    return res.data.data.callSession;
  },
  async end(callId, reason = 'ended') {
    const res = await apiClient.post(`/calls/${callId}/end`, { reason });
    return res.data.data.callSession;
  }
};
