/**
 * API Configuration — Dynamic Base URL for Web & Native (Capacitor) environments.
 *
 * When running inside a Capacitor Android WebView, `localhost` refers to the
 * device itself (which has no server). Android emulators map `10.0.2.2` to the
 * host machine's loopback. For physical USB-tethered devices, replace with
 * your laptop's LAN IP (e.g., 192.168.1.50).
 *
 * Priority:
 *   1. VITE_API_URL env variable (set in .env for dev overrides)
 *   2. Auto-detect Capacitor native → 10.0.2.2
 *   3. Fallback to localhost for standard browser dev
 */

/**
 * API Configuration — Dynamic Base URL for Web & Native (Capacitor Android) environments.
 *
 * When running in standard web mode (Cloud Run or local preview), relative paths ('')
 * route to Express/Vite seamlessly.
 *
 * When running inside a compiled native Android APK (Capacitor WebView), the app
 * automatically routes API calls to the hosted Cloud Run production backend.
 */

// Deployed Cloud Run Service Backend URL for Native Android APK
export const CLOUD_RUN_BACKEND_URL =
  'https://ais-pre-3ojkvj6aqduamg2fq6gzzw-45966220463.asia-southeast1.run.app';

export function getApiBaseUrl() {
  if (import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL.replace(/\/+$/, '');
  }

  if (typeof window !== 'undefined') {
    // Custom user override if saved
    const customUrl = localStorage.getItem('makansini_custom_api_url');
    if (customUrl) return customUrl.replace(/\/+$/, '');

    // Check if running inside Capacitor Android native environment
    const isCapacitorNative =
      window.Capacitor?.isNativePlatform?.() ||
      window.location.protocol === 'capacitor:' ||
      window.location.protocol === 'file:' ||
      (window.location.hostname === 'localhost' && !window.location.port);

    if (isCapacitorNative) {
      return CLOUD_RUN_BACKEND_URL;
    }
  }

  // Default for browser / Cloud Run container: relative path
  return '';
}

export const API_BASE_URL = getApiBaseUrl();

