import { API_BASE_URL as API_URL } from '../config/api';

export function createSessionId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Fire-and-forget PM telemetry event sender.
 * Uses sendBeacon for outbound links (e.g. Google Maps clicks) so navigation never drops events.
 */
export function trackEvent(payload, { beacon = false } = {}) {
  if (!payload || !payload.session_id || !payload.type) return;

  const url = `${API_URL}/api/events`;
  const serialized = JSON.stringify(payload);

  try {
    if (beacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([serialized], { type: 'text/plain;charset=UTF-8' });
      const sent = navigator.sendBeacon(url, blob);
      if (sent) return;
    }

    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: serialized,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Telemetry must never break UX
  }
}
