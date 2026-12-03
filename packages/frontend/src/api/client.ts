import { useAuthStore } from '../state/authStore';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000';

type UrlEnv = Partial<Pick<ImportMetaEnv, 'VITE_EXTRACT_URL' | 'VITE_TRANSLATE_URL' | 'VITE_NARRATE_URL'>>;

/**
 * Slow endpoints are Lambda Function URLs in a deployed env (API Gateway cuts requests at 30s);
 * unset locally, so everything goes to the dev server.
 */
export function resolveUrl(path: string, env: UrlEnv = import.meta.env, apiBaseUrl = API_BASE_URL): string {
  const functionUrls: Record<string, string | undefined> = {
    '/chapters/extract': env.VITE_EXTRACT_URL,
    '/chapters/translate': env.VITE_TRANSLATE_URL,
    '/chapters/narrate': env.VITE_NARRATE_URL,
  };
  return functionUrls[path] || `${apiBaseUrl}${path}`;
}

export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function apiRequest<T>(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown } = {},
): Promise<T> {
  const { token } = useAuthStore.getState();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(resolveUrl(path), {
    method: options.method ?? 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (response.status === 401) {
    useAuthStore.getState().logout();
    throw new ApiError(401, 'Session expired — please log in again');
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(response.status, payload.error ?? 'Something went wrong');
  }
  return payload as T;
}
