import { Platform } from 'react-native';
import { DEFAULT_CITY_PRESETS, FacMartApiClient } from '@facmart/shared';

function resolveDefaultApiUrl(): string {
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/+$/, '');
  }
  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:4000';
  }
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return `${window.location.protocol}//${window.location.hostname}:4000`;
  }
  return 'http://localhost:4000';
}

export const MOBILE_API_BASE_URL = resolveDefaultApiUrl();

export function resolveAssetUrl(pathOrUrl: string | null | undefined): string {
  const path = pathOrUrl || '/parts/generic-part.png';
  if (/^https?:\/\//.test(path)) return path;
  return `${MOBILE_API_BASE_URL.replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
}

export function createMobileApiClient(
  getToken: () => string | null,
  onUnauthorized?: () => void
): FacMartApiClient {
  return new FacMartApiClient({
    baseUrl: MOBILE_API_BASE_URL,
    getToken,
    onUnauthorized,
  });
}

export const MOBILE_CITY_PRESETS = DEFAULT_CITY_PRESETS;
