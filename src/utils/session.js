import { API_BASE_URL as API_URL } from '../config/api';

const TOKEN_STORAGE_KEY = 'makansini_token';

let memoryToken = null;
let inflightBootstrap = null;

function readStoredToken() {
  try {
    const stored = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (stored && stored !== 'mock_token' && stored.includes('.')) {
      return stored;
    }
    if (stored === 'mock_token') {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return null;
}

function persistToken(token) {
  memoryToken = token;
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export async function refreshSessionToken() {
  persistToken(null);
  if (!inflightBootstrap) {
    inflightBootstrap = (async () => {
      const res = await fetch(`${API_URL}/api/auth/session`, {
        method: 'POST',
      });
      if (!res.ok) {
        throw new Error(`Session bootstrap failed (${res.status})`);
      }
      const data = await res.json();
      if (!data?.token) {
        throw new Error('Session bootstrap response missing token');
      }
      persistToken(data.token);
      return data.token;
    })().finally(() => {
      inflightBootstrap = null;
    });
  }
  return inflightBootstrap;
}

export async function getSessionToken() {
  if (memoryToken) return memoryToken;
  const stored = readStoredToken();
  if (stored) {
    memoryToken = stored;
    return stored;
  }
  return refreshSessionToken();
}

export async function authFetch(url, options = {}) {
  const token = await getSessionToken();
  const buildHeaders = (tok) => ({
    ...(options.headers || {}),
    Authorization: `Bearer ${tok}`,
  });

  let response = await fetch(url, {
    ...options,
    headers: buildHeaders(token),
  });

  if (response.status === 401) {
    const freshToken = await refreshSessionToken();
    response = await fetch(url, {
      ...options,
      headers: buildHeaders(freshToken),
    });
  }

  return response;
}
