import { apiClient, requestSessionRefresh } from './apiClient.js';

export async function login(email, password) {
  const response = await apiClient.post('/auth/login', { email, password });
  return response.data.data;
}

export function refreshSession() {
  return requestSessionRefresh();
}

export async function logout() {
  await apiClient.post('/auth/logout');
}

export async function getProfile() {
  const response = await apiClient.get('/auth/profile');
  return response.data.data.user;
}

export async function updateProfile(payload) {
  const response = await apiClient.patch('/auth/profile', payload);
  return response.data.data.user;
}

export async function changePassword(payload) {
  const response = await apiClient.post('/auth/change-password', payload);
  return response.data;
}

export async function requestCampusConnectHandoff() {
  const response = await apiClient.post('/auth/campusconnect-handoff');
  return response.data.data;
}
