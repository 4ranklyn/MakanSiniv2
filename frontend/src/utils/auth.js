import { API_BASE_URL } from '../config/api';

const TOKEN_STORAGE_KEY = 'makansini_token';
const USER_ID_STORAGE_KEY = 'makansini_user_id';

let cachedToken = null;
let inflightSessionPromise = null;

function isValidJWTFormat(token) {
  if (typeof token !== 'string') return false;
  const parts = token.split('.');
  return parts.length === 3 && parts.every((part) => part.length > 0);
}

export function clearSessionToken() {
  cachedToken = null;
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_ID_STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted WebViews
  }
}

export async function getSessionToken() {
  if (isValidJWTFormat(cachedToken)) {
    return cachedToken;
  }

  try {
    const stored = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (isValidJWTFormat(stored)) {
      cachedToken = stored;
      return stored;
    }
  } catch {
    // Ignore storage read errors
  }

  if (!inflightSessionPromise) {
    inflightSessionPromise = (async () => {
      const response = await fetch(`${API_BASE_URL}/api/auth/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      if (!response.ok) {
        throw new Error('Failed to acquire session token');
      }

      const data = await response.json();
      if (!isValidJWTFormat(data.token)) {
        throw new Error('Invalid session token received');
      }

      cachedToken = data.token;
      try {
        localStorage.setItem(TOKEN_STORAGE_KEY, data.token);
        if (data.user_id) {
          localStorage.setItem(USER_ID_STORAGE_KEY, data.user_id);
        }
      } catch {
        // Ignore storage write errors
      }
      return data.token;
    })().finally(() => {
      inflightSessionPromise = null;
    });
  }

  return inflightSessionPromise;
}

export async function authFetch(url, options = {}) {
  const token = await getSessionToken();
  const headers = {
    ...(options.headers || {}),
    Authorization: `Bearer ${token}`,
  };

  let response = await fetch(url, { ...options, headers });

  if (response.status === 401) {
    clearSessionToken();
    const refreshedToken = await getSessionToken();
    response = await fetch(url, {
      ...options,
      headers: {
        ...(options.headers || {}),
        Authorization: `Bearer ${refreshedToken}`,
      },
    });
  }

  return response;
}
