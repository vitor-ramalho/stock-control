import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { toast } from 'sonner';
import { useAuthStore } from './store';

const baseURL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000/api';

const api = axios.create({
  baseURL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor to add auth token (tenant comes from the JWT server-side)
api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    if (typeof window !== 'undefined') {
      const token = localStorage.getItem('token');
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    }

    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

export const MODULE_DISABLED_EVENT = 'softv:module-disabled';

const AUTH_PATHS = ['/auth/login', '/auth/refresh', '/auth/register'];

type RetriableConfig = InternalAxiosRequestConfig & { _retried?: boolean };

// Single-flight: concurrent 401s share one refresh call (refresh tokens rotate).
let refreshInFlight: Promise<string> | null = null;

function refreshAccessToken(): Promise<string> {
  refreshInFlight ??= (async () => {
    const { refreshToken, setTokens } = useAuthStore.getState();
    if (!refreshToken) throw new Error('No refresh token');
    // Bare axios: must not go through this instance's interceptors.
    const { data } = await axios.post<{ access_token: string; refresh_token: string }>(
      `${baseURL}/auth/refresh`,
      { refresh_token: refreshToken },
    );
    setTokens(data.access_token, data.refresh_token);
    return data.access_token;
  })().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

function forceLogout() {
  if (typeof window === 'undefined') return;
  useAuthStore.getState().logout();
  // Only redirect if not already on login page
  if (window.location.pathname !== '/login') {
    window.location.href = '/login';
  }
}

// Response interceptor for error handling
api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as RetriableConfig | undefined;
    if (error.response?.status === 401 && original) {
      const isAuthCall = AUTH_PATHS.some((p) => original.url?.includes(p));
      if (!isAuthCall && !original._retried) {
        original._retried = true;
        try {
          const token = await refreshAccessToken();
          original.headers.Authorization = `Bearer ${token}`;
          return api(original);
        } catch {
          forceLogout();
        }
      } else if (!isAuthCall) {
        forceLogout();
      }
    }
    const data = error.response?.data as { code?: string } | undefined;
    if (error.response?.status === 403 && data?.code === 'MODULE_DISABLED' && typeof window !== 'undefined') {
      // Providers refetches /me/modules; ModuleGate/sidebar react. No redirect (avoids loops).
      window.dispatchEvent(new Event(MODULE_DISABLED_EVENT));
    }
    if (error.response?.status === 403 && typeof window !== 'undefined') {
      const d = error.response.data as { code?: string; message?: string } | undefined;
      // Fixed id: a burst of blocked requests shows one toast.
      if (d?.code === 'SUBSCRIPTION_RESTRICTED') {
        toast.error(d.message || 'Plano restrito: esta ação está bloqueada. Fale com a softV.', { id: 'subscription-restricted' });
      }
    }
    return Promise.reject(error);
  }
);

/** User-facing text for a failed request: network failure, Nest's string or string[] message, else fallback. */
export function apiErrorMessage(error: unknown, fallback: string): string {
  if (!axios.isAxiosError(error)) return fallback;
  if (!error.response) return 'Não foi possível conectar ao servidor. Verifique sua internet e tente novamente.';
  const message = (error.response.data as { message?: unknown } | undefined)?.message;
  if (Array.isArray(message)) return message.filter((m) => typeof m === 'string').join('; ') || fallback;
  return typeof message === 'string' && message ? message : fallback;
}

/** API error code (e.g. TENANT_INACTIVE), when the body carries one. */
export function apiErrorCode(error: unknown): string | undefined {
  if (!axios.isAxiosError(error)) return undefined;
  const code = (error.response?.data as { code?: unknown } | undefined)?.code;
  return typeof code === 'string' ? code : undefined;
}

export default api;
