import {
  DEFAULT_CITY_PRESETS,
  FacMartApiClient,
  type AuthSession,
  type CityPreset,
} from '@facmart/shared';

const STORAGE_KEY = 'facmart_session_v1';

export type { CityPreset };
export const CITY_PRESETS = DEFAULT_CITY_PRESETS;

export function loadStoredSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthSession) : null;
  } catch {
    return null;
  }
}

export function saveStoredSession(session: AuthSession | null): void {
  if (!session) {
    localStorage.removeItem(STORAGE_KEY);
  } else {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  }
}

const API_BASE = (
  import.meta.env.DEV
    ? (import.meta.env.VITE_DEV_API_URL ?? '')
    : (import.meta.env.VITE_API_BASE_URL ?? '')
).replace(/\/+$/, '');

export function resolveWebAssetUrl(pathOrUrl: string | null | undefined): string {
  const path = pathOrUrl || '/parts/generic-part.png';
  if (/^https?:\/\//i.test(path) || path.startsWith('data:') || path.startsWith('blob:')) {
    return path;
  }
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return API_BASE ? `${API_BASE}${normalized}` : normalized;
}

export function createWebApiClient(onUnauthorized?: () => void): FacMartApiClient {
  return new FacMartApiClient({
    baseUrl: API_BASE,
    getToken: () => loadStoredSession()?.accessToken ?? null,
    onUnauthorized,
  });
}
