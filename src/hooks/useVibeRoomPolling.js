import { useEffect, useState } from 'react';
import { API_BASE_URL as API_URL } from '../config/api';

const POLL_INTERVAL_MS = 2500;

/**
 * Polls GET /api/rooms/status while a Vibe Room is active and unmatched.
 * Owned by App.jsx so polling continues across tab switches and deck completion.
 */
export function useVibeRoomPolling({ roomId, token, isMatched, onMatch }) {
  const [memberCount, setMemberCount] = useState(1);

  useEffect(() => {
    if (!roomId || isMatched) return undefined;

    let active = true;
    let currentController = null;

    const pollStatus = async () => {
      if (!active) return;
      currentController = new AbortController();
      try {
        const headers = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch(
          `${API_URL}/api/rooms/status?room_id=${encodeURIComponent(roomId)}`,
          {
            headers,
            signal: currentController.signal,
          }
        );
        if (!active || !res.ok) return;
        const data = await res.json();
        if (!active) return;

        const nextCount = data.member_count ?? data.memberCount;
        if (typeof nextCount === 'number' && nextCount > 0) {
          setMemberCount(nextCount);
        }

        if (data.match && data.restaurant) {
          onMatch?.(data.restaurant);
        }
      } catch {
        // Ignore transient network errors or aborted requests during polling
      }
    };

    pollStatus();
    const timer = setInterval(pollStatus, POLL_INTERVAL_MS);

    return () => {
      active = false;
      clearInterval(timer);
      currentController?.abort();
    };
  }, [roomId, token, isMatched, onMatch]);

  return { memberCount: roomId ? memberCount : 1 };
}
