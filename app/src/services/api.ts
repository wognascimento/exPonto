import axios from 'axios';
import { clearStoredAuth, getStoredAuthToken, notifyUnauthorizedSession } from './authSession';

const BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL || 'http://192.168.3.156:5000';
let unauthorizedSessionNotified = false;
const API_OFFLINE_MESSAGE =
  'Nao foi possivel conectar com a API. Verifique se a API esta online e se o dispositivo esta na mesma rede.';
const API_TIMEOUT_MESSAGE =
  'A API demorou para responder. Verifique se o servidor esta online e tente novamente.';

export function resetUnauthorizedSessionNotification(): void {
  unauthorizedSessionNotified = false;
}

export function isApiConnectionError(error: any): boolean {
  if (!error || error.response) return false;

  const code = String(error.code || '').toUpperCase();
  const message = String(error.message || '').toLowerCase();

  return (
    code === 'ECONNABORTED' ||
    code === 'ERR_NETWORK' ||
    message.includes('network error') ||
    message.includes('timeout') ||
    message.includes('failed to fetch') ||
    message.includes('network request failed')
  );
}

export function getApiErrorMessage(error: any, fallback = 'Falha na comunicacao com a API.'): string {
  if (isApiConnectionError(error)) {
    const code = String(error?.code || '').toUpperCase();
    const message = String(error?.message || '').toLowerCase();
    return code === 'ECONNABORTED' || message.includes('timeout') ? API_TIMEOUT_MESSAGE : API_OFFLINE_MESSAGE;
  }

  return error?.response?.data?.detail || error?.message || fallback;
}

export const api = axios.create({
  baseURL: `${BACKEND_URL}/api`,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor for logging
api.interceptors.request.use(
  async (config) => {
    if (!config.headers.Authorization && !api.defaults.headers.common['Authorization']) {
      const storedToken = await getStoredAuthToken();
      if (storedToken) {
        api.defaults.headers.common['Authorization'] = `Bearer ${storedToken}`;
        config.headers.Authorization = `Bearer ${storedToken}`;
      }
    }

    console.log('API Request:', config.method?.toUpperCase(), config.url);
    return config;
  },
  (error) => {
    console.error('API Request Error:', error);
    return Promise.reject(error);
  }
);

// Response interceptor for error handling
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (isApiConnectionError(error)) {
      error.userMessage = getApiErrorMessage(error);
    }

    if (!(error.config as any)?.skipErrorLog) {
      console.error('API Error:', error.response?.data || error.message);
    }

    const status = error.response?.status;
    const url = String(error.config?.url || '');
    const isAuthRequest = url.includes('/auth/login') || url.includes('/auth/register');

    if (status === 401 && !isAuthRequest && !unauthorizedSessionNotified) {
      unauthorizedSessionNotified = true;
      await clearStoredAuth();
      delete api.defaults.headers.common['Authorization'];
      notifyUnauthorizedSession();
    }

    return Promise.reject(error);
  }
);
