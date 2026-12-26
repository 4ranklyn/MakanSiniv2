import { useState, useCallback, useEffect, lazy, Suspense } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { API_BASE_URL as API_URL } from './config/api';
import SurveyView from './components/SurveyView';
import LiveRegion from './components/ui/LiveRegion';
import StatusAlert from './components/ui/StatusAlert';
import { DEFAULT_LOCATION } from './utils/haversine';
import { createSessionId, trackEvent } from './utils/telemetry';
import { authFetch, getSessionToken } from './utils/session';
import { usePWA } from './hooks/usePWA';
import { useVibeRoomPolling } from './hooks/useVibeRoomPolling';
import { Compass, MessageSquare, AlertCircle, X, Download, WifiOff } from 'lucide-react';

const SwipeArena = lazy(() => import('./components/SwipeArena'));
const ResultView = lazy(() => import('./components/ResultView'));
const CommunityView = lazy(() => import('./components/CommunityView'));

const INITIAL_SURVEY_DRAFT = {
  craving: '',
  maxDistance: 5.0,
  priceLevels: [1, 2],
  roomCode: '',
  showRoomModal: false,
  joinError: null,
};

/* ── Page transition variants ── */
const pageVariants = {
  initial: { opacity: 0, y: 40, scale: 0.96 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.5, ease: [0.34, 1.56, 0.64, 1] },
  },
  exit: {
    opacity: 0,
    y: -30,
    scale: 0.96,
    transition: { duration: 0.3, ease: [0.4, 0, 0.2, 1] },
  },
};

/* ── Helper Classifiers for Backend Locations (Pure Module-Level) ── */
function classifyBudget(name) {
  const lowercaseName = (name || '').toLowerCase();
  if (
    lowercaseName.includes('hotel') ||
    lowercaseName.includes('cafe') ||
    lowercaseName.includes('steak') ||
    lowercaseName.includes('resto') ||
    lowercaseName.includes('lounge') ||
    lowercaseName.includes('bistro')
  ) {
    return 'HIGH';
  }
  if (
    lowercaseName.includes('warung') ||
    lowercaseName.includes('angkringan') ||
    lowercaseName.includes('es teh') ||
    lowercaseName.includes('geprek') ||
    lowercaseName.includes('kantin') ||
    lowercaseName.includes('pujasera')
  ) {
    return 'LOW';
  }
  return 'MED';
}

function classifyCategory(name) {
  const lowercaseName = (name || '').toLowerCase();
  if (
    lowercaseName.includes('kopi') ||
    lowercaseName.includes('coffee') ||
    lowercaseName.includes('teh') ||
    lowercaseName.includes('es ') ||
    lowercaseName.includes('juice') ||
    lowercaseName.includes('drink') ||
    lowercaseName.includes('cafe')
  ) {
    return 'Caffeine';
  }
  if (
    lowercaseName.includes('snack') ||
    lowercaseName.includes('roti') ||
    lowercaseName.includes('martabak') ||
    lowercaseName.includes('cemilan') ||
    lowercaseName.includes('gorengan') ||
    lowercaseName.includes('pisang') ||
    lowercaseName.includes('donut') ||
    lowercaseName.includes('angkringan') ||
    lowercaseName.includes('serabi') ||
    lowercaseName.includes('bakso') ||
    lowercaseName.includes('soto')
  ) {
    return 'Vibe / Snack';
  }
  return 'Heavy Meal';
}

function mapBackendLocations(data) {
  return (data || []).map((loc, idx) => {
    const cat = classifyCategory(loc.name);
    const budg = classifyBudget(loc.name);
    const distTag = loc.distance <= 1.5 ? 'WALK' : loc.distance <= 5.0 ? 'RIDE' : 'GLOBAL';
    return {
      id: loc.id,
      name: loc.name,
      rating: loc.rating,
      distance: distTag,
      distanceKm: loc.distance,
      address: loc.address,
      lat: loc.latitude,
      lng: loc.longitude,
      mapsUrl: loc.mapsUrl,
      category: cat,
      budget: budg,
      imageUrl: loc.imageUrl || '',
      rank: idx + 1,
    };
  });
}

function getUserLocation() {
  return new Promise((resolve) => {
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => resolve(DEFAULT_LOCATION),
        { enableHighAccuracy: false, timeout: 5000, maximumAge: 60000 }
      );
    } else {
      resolve(DEFAULT_LOCATION);
    }
  });
}

function ViewLoadingFallback({ label }) {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '48px 20px',
        color: 'var(--color-ink-muted)',
        fontSize: '0.875rem',
        fontWeight: 600,
      }}
    >
      {label}
    </div>
  );
}

export default function App() {
  const { t, i18n } = useTranslation();
  const { isOnline, canInstall, isIosInstallHint, promptInstall, dismissInstall } = usePWA();
  const [showIosHint, setShowIosHint] = useState(false);

  /* ── Global State ── */
  const [token, setToken] = useState(null);

  useEffect(() => {
    let active = true;
    getSessionToken()
      .then((tok) => {
        if (active) setToken(tok);
      })
      .catch((err) => {
        console.warn('Session bootstrap failed:', err);
      });
    return () => {
      active = false;
    };
  }, []);
  const [appState, setAppState] = useState('SURVEY');
  const [currentTab, setCurrentTab] = useState(() => {
    if (typeof window === 'undefined') return 'discover';
    const tabParam = new URLSearchParams(window.location.search).get('tab');
    return tabParam === 'community' ? 'community' : 'discover';
  }); // 'discover' | 'community'
  const [, setUserFilters] = useState({
    budget: null,
    distance: null,
    mood: null,
  });
  const [, setUserLocation] = useState({ lat: null, lng: null });
  const [locations, setLocations] = useState([]);
  const [errorMessage, setErrorMessage] = useState(null);

  /* ── Lifted Survey & Swipe Arena Session State (preserved across tabs) ── */
  const [surveyDraft, setSurveyDraft] = useState(INITIAL_SURVEY_DRAFT);
  const [arenaIndex, setArenaIndex] = useState(0);
  const [arenaAccepted, setArenaAccepted] = useState([]);
  const [arenaPasses, setArenaPasses] = useState([]);

  /* ── Vibe Room & Telemetry Session State ── */
  const [currentRoomId, setCurrentRoomId] = useState(null);
  const [roomMatch, setRoomMatch] = useState(null);
  const [sessionId, setSessionId] = useState(() => createSessionId());
  const [sessionStartMs, setSessionStartMs] = useState(null);
  const [sessionSwipeCount, setSessionSwipeCount] = useState(0);

  const [acceptedLocations, setAcceptedLocations] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  /* ── Sync <html lang="..."> with active i18n language ── */
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = i18n.language || 'id';
    }
  }, [i18n.language]);

  /* ── Sync active tab with ?tab= URL query param ── */
  const handleSelectTab = useCallback((nextTab) => {
    setCurrentTab(nextTab);
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (nextTab === 'community') {
      url.searchParams.set('tab', 'community');
    } else {
      url.searchParams.delete('tab');
    }
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handlePopState = () => {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      setCurrentTab(tabParam === 'community' ? 'community' : 'discover');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleSurveyDraftChange = useCallback((patchOrUpdater) => {
    setSurveyDraft((prev) =>
      typeof patchOrUpdater === 'function'
        ? patchOrUpdater(prev)
        : { ...prev, ...patchOrUpdater }
    );
  }, []);

  /* ── Room Match Handler ── */
  const handleRoomMatch = useCallback(
    (restaurant) => {
      setRoomMatch(restaurant);
      if (restaurant?.name) {
        setLiveAnnouncement(t('consensus_announced', { name: restaurant.name }));
      }
      trackEvent({
        session_id: sessionId,
        type: 'room_match',
        mode: 'room',
        restaurant_id: restaurant?.id,
        restaurant_name: restaurant?.name,
        elapsed_ms: sessionStartMs ? Date.now() - sessionStartMs : undefined,
      });
    },
    [sessionId, sessionStartMs, t]
  );

  /* ── Background Vibe Room Polling (persists across tabs & deck completion) ── */
  const { memberCount: roomMemberCount } = useVibeRoomPolling({
    roomId: currentRoomId,
    token,
    isMatched: Boolean(roomMatch),
    onMatch: handleRoomMatch,
  });

  const handleArenaProgressChange = useCallback(({ nextIndex, nextAccepted, passedLocation }) => {
    if (typeof nextIndex === 'number') setArenaIndex(nextIndex);
    if (Array.isArray(nextAccepted)) setArenaAccepted(nextAccepted);
    if (passedLocation) setArenaPasses((prev) => [...prev, passedLocation]);
  }, []);

  /* ── Phase 1 → 2 transition (Solo Mode) ── */
  const handleSurveyComplete = useCallback(
    ({ craving, max_distance, price_levels }) => {
      const nextSessionId = createSessionId();
      const startedAt = Date.now();
      setSessionId(nextSessionId);
      setSessionStartMs(startedAt);
      setSessionSwipeCount(0);
      trackEvent({ session_id: nextSessionId, type: 'craving_submit', mode: 'solo' });

      setIsLoading(true);
      setLiveAnnouncement(t('loading_title'));
      setErrorMessage(null);
      setCurrentRoomId(null);
      setRoomMatch(null);
      setArenaIndex(0);
      setArenaAccepted([]);
      setArenaPasses([]);
      setUserFilters((prev) => ({ ...prev, mood: craving }));

      const proceed = async (lat, lng) => {
        setUserLocation({ lat, lng });
        try {
          const headers = {
            'Content-Type': 'application/json',
            'Accept-Language': i18n.language,
          };

          const response = await authFetch(`${API_URL}/api/recommendations`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              latitude: lat,
              longitude: lng,
              craving,
              max_distance,
              price_levels,
              session_id: nextSessionId,
            }),
          });

          if (!response.ok) throw new Error('Failed to fetch recommendations');
          const data = await response.json();
          const finalChoices = mapBackendLocations(data).slice(0, 10);

          if (finalChoices.length === 0) console.warn('No restaurants found');

          setLocations(finalChoices);
          setAcceptedLocations([]);
          setAppState('ARENA');
        } catch (err) {
          console.error('Error fetching recommendations:', err);
          setLocations([]);
          setErrorMessage(t('error_fetching'));
        } finally {
          setIsLoading(false);
        }
      };

      getUserLocation().then(({ lat, lng }) => proceed(lat, lng));
    },
    [i18n.language, t]
  );

  /* ── Create Vibe Room ── */
  const handleCreateRoom = useCallback(
    async ({ craving, max_distance, price_levels }) => {
      const nextSessionId = createSessionId();
      setSessionId(nextSessionId);
      setSessionStartMs(Date.now());
      setSessionSwipeCount(0);
      trackEvent({ session_id: nextSessionId, type: 'craving_submit', mode: 'room' });

      setIsLoading(true);
      setLiveAnnouncement(t('loading_title'));
      setErrorMessage(null);
      setArenaIndex(0);
      setArenaAccepted([]);
      setArenaPasses([]);
      try {
        const { lat, lng } = await getUserLocation();
        setUserLocation({ lat, lng });

        const response = await authFetch(`${API_URL}/api/rooms/create`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept-Language': i18n.language,
          },
          body: JSON.stringify({
            latitude: lat,
            longitude: lng,
            craving,
            max_distance,
            price_levels,
            session_id: nextSessionId,
          }),
        });

        if (!response.ok) throw new Error('Failed to create room');
        const data = await response.json();

        const finalChoices = mapBackendLocations(data.restaurants).slice(0, 10);
        setCurrentRoomId(data.room_id);
        setLocations(finalChoices);
        setAcceptedLocations([]);
        setRoomMatch(null);
        setAppState('ARENA');
      } catch (err) {
        console.error('Error creating room:', err);
        setErrorMessage(t('error_creating_room'));
      } finally {
        setIsLoading(false);
      }
    },
    [i18n.language, t]
  );

  /* ── Join Vibe Room ── */
  const handleJoinRoom = useCallback(
    async (roomCode) => {
      setIsLoading(true);
      setLiveAnnouncement(t('loading_title'));
      setErrorMessage(null);
      setSurveyDraft((prev) => ({ ...prev, joinError: null }));
      setArenaIndex(0);
      setArenaAccepted([]);
      setArenaPasses([]);
      try {
        const response = await authFetch(`${API_URL}/api/rooms/join`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept-Language': i18n.language,
          },
          body: JSON.stringify({ room_id: roomCode }),
        });

        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          throw new Error(errData.error || 'Room not found');
        }
        const data = await response.json();

        const finalChoices = mapBackendLocations(data.restaurants).slice(0, 10);
        setCurrentRoomId(data.room_id);
        setLocations(finalChoices);
        setAcceptedLocations([]);
        setRoomMatch(null);
        setAppState('ARENA');
      } catch (err) {
        console.error('Error joining room:', err);
        const msg = t('error_joining_room', { message: err.message });
        setErrorMessage(msg);
        setSurveyDraft((prev) => ({ ...prev, joinError: msg }));
      } finally {
        setIsLoading(false);
      }
    },
    [i18n.language, t]
  );

  /* ── Arena → Verdict ── */
  const handleArenaComplete = useCallback(
    (accepted, swipeTotal = 0) => {
      const mode = currentRoomId ? 'room' : 'solo';
      const elapsedMs = sessionStartMs ? Date.now() - sessionStartMs : undefined;
      setSessionSwipeCount(swipeTotal);

      if (accepted.length === 0) {
        trackEvent({
          session_id: sessionId,
          type: 'desperation_trigger',
          mode,
          swipe_count: swipeTotal,
          elapsed_ms: elapsedMs,
        });
      }

      let finalized = [...accepted].sort((a, b) => Number(Boolean(b.superliked)) - Number(Boolean(a.superliked)));
      if (finalized.length < 3) {
        const acceptedIds = new Set(finalized.map((loc) => loc.id));
        const remaining = locations.filter((loc) => !acceptedIds.has(loc.id));
        remaining.sort((a, b) => b.rating - a.rating);
        for (const loc of remaining) {
          if (finalized.length >= 3) break;
          finalized.push(loc);
        }
      }
      finalized = finalized.slice(0, 3);
      trackEvent({
        session_id: sessionId,
        type: 'verdict_shown',
        mode,
        liked_count: accepted.length,
        swipe_count: swipeTotal,
        elapsed_ms: elapsedMs,
      });
      setAcceptedLocations(finalized);
      setAppState('VERDICT');
    },
    [locations, currentRoomId, sessionId, sessionStartMs]
  );

  /* ── Restart Protocol ── */
  const handleRestart = useCallback(() => {
    setAppState('SURVEY');
    setSurveyDraft(INITIAL_SURVEY_DRAFT);
    setUserFilters({ budget: null, distance: null, mood: null });
    setUserLocation({ lat: null, lng: null });
    setLocations([]);
    setAcceptedLocations([]);
    setArenaIndex(0);
    setArenaAccepted([]);
    setArenaPasses([]);
    setCurrentRoomId(null);
    setRoomMatch(null);
    setErrorMessage(null);
  }, []);

  const handleLanguageToggle = () => {
    const nextLang = i18n.language === 'id' ? 'en' : 'id';
    i18n.changeLanguage(nextLang);
    localStorage.setItem('makansini_lang', nextLang);
  };

  return (
    <div className="page-container">
      {/* Persistent polite live region outside AnimatePresence */}
      <LiveRegion id="app-live-status" message={liveAnnouncement} politeness="polite" />

      {/* ── Brand Header ── */}
      <header
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr auto 1fr',
          alignItems: 'center',
          gap: '8px',
          padding: '12px 20px 6px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
          {(canInstall || isIosInstallHint) && (
            <button
              type="button"
              onClick={() => (canInstall ? promptInstall() : setShowIosHint((v) => !v))}
              style={{
                background: 'var(--color-accent)',
                border: 'none',
                borderRadius: '20px',
                minHeight: '40px',
                padding: '6px 12px',
                color: '#fff',
                fontSize: '0.75rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                boxShadow: 'var(--shadow-card)',
                whiteSpace: 'nowrap',
              }}
              aria-label={t('install_app')}
            >
              <Download size={14} aria-hidden="true" />
              {t('install_app')}
            </button>
          )}
        </div>

        <div style={{ textAlign: 'center', minWidth: 0 }}>
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.34, 1.56, 0.64, 1] }}
          >
            <h1
              style={{
                fontFamily: 'var(--font-heading)',
                fontSize: '1.25rem',
                fontWeight: 800,
                letterSpacing: '-0.02em',
                color: 'var(--color-ink)',
                margin: 0,
                lineHeight: 1.2,
              }}
            >
              Makan<span style={{ color: 'var(--color-accent)' }}>Sini</span>
            </h1>
            <p
              style={{
                fontSize: '0.75rem',
                fontWeight: 500,
                color: 'var(--color-ink-muted)',
                marginTop: '2px',
                marginBottom: 0,
              }}
            >
              {t('app_tagline')}
            </p>
          </motion.div>
        </div>

        {/* ── Accessible Language Toggle ── */}
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button
            id="btn-language-toggle"
            type="button"
            onClick={handleLanguageToggle}
            aria-label={t('switch_language')}
            aria-pressed={i18n.language === 'en'}
            style={{
              background: 'var(--color-card-bg)',
              border: '1px solid var(--color-card-border)',
              borderRadius: '20px',
              minHeight: '40px',
              padding: '6px 12px',
              color: 'var(--color-ink)',
              fontSize: '0.75rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              boxShadow: 'var(--shadow-card)',
              whiteSpace: 'nowrap',
            }}
          >
            <span
              aria-hidden="true"
              style={{ color: i18n.language === 'id' ? 'var(--color-accent)' : 'var(--color-ink-muted)' }}
            >
              ID
            </span>
            <span aria-hidden="true" style={{ color: 'var(--color-card-border)' }}>
              /
            </span>
            <span
              aria-hidden="true"
              style={{ color: i18n.language === 'en' ? 'var(--color-accent)' : 'var(--color-ink-muted)' }}
            >
              EN
            </span>
          </button>
        </div>
      </header>

      {/* ── Offline Status Banner ── */}
      <StatusAlert
        role="status"
        style={{
          margin: '0 20px 10px',
          padding: '10px 14px',
          borderRadius: '12px',
          background: 'rgba(30, 27, 24, 0.92)',
          color: '#FAF7F2',
          fontSize: '0.8rem',
          fontWeight: 600,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          zIndex: 20,
        }}
      >
        {!isOnline ? (
          <>
            <WifiOff size={16} aria-hidden="true" style={{ flexShrink: 0, color: '#FDBA74' }} />
            <span>{t('offline_banner')}</span>
          </>
        ) : null}
      </StatusAlert>

      {/* ── iOS Safari Add-to-Home-Screen Hint ── */}
      <AnimatePresence>
        {showIosHint && isIosInstallHint && (
          <motion.div
            initial={{ opacity: 0, y: -10, height: 0 }}
            animate={{ opacity: 1, y: 0, height: 'auto' }}
            exit={{ opacity: 0, y: -10, height: 0 }}
            style={{
              margin: '0 20px 10px',
              padding: '10px 14px',
              borderRadius: '12px',
              background: 'var(--color-card-bg)',
              border: '1px solid var(--color-card-border)',
              boxShadow: 'var(--shadow-card)',
              color: 'var(--color-ink)',
              fontSize: '0.8rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              zIndex: 20,
            }}
          >
            <span>{t('install_ios_hint')}</span>
            <button
              type="button"
              onClick={() => {
                setShowIosHint(false);
                dismissInstall();
              }}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--color-ink-muted)',
                cursor: 'pointer',
                padding: '2px',
                display: 'flex',
                alignItems: 'center',
              }}
              aria-label={t('dismiss_install_hint')}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Persistent Accessible Error Notification Banner ── */}
      <StatusAlert
        id="app-error-alert"
        role="alert"
        style={{
          margin: '0 20px 12px',
          padding: '12px 16px',
          borderRadius: '12px',
          background: 'rgba(200, 30, 30, 0.1)',
          border: '1px solid rgba(200, 30, 30, 0.3)',
          color: '#991B1B',
          fontSize: '0.875rem',
          fontWeight: 600,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          zIndex: 20,
        }}
      >
        {errorMessage ? (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <AlertCircle size={18} aria-hidden="true" style={{ flexShrink: 0 }} />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#991B1B',
                cursor: 'pointer',
                padding: '2px',
                display: 'flex',
                alignItems: 'center',
              }}
              aria-label={t('dismiss_error')}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </>
        ) : null}
      </StatusAlert>

      {/* ── Phase Router ── */}
      <main
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          paddingBottom: 'calc(24px + env(safe-area-inset-bottom, 0px))',
        }}
      >
        <AnimatePresence mode="wait">
          {currentTab === 'community' ? (
            <motion.div
              key="community"
              variants={pageVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              style={{ flex: 1, display: 'flex', flexDirection: 'column' }}
            >
              <Suspense fallback={<ViewLoadingFallback label={t('loading_view')} />}>
                <CommunityView likedRestaurants={locations} />
              </Suspense>
            </motion.div>
          ) : isLoading ? (
            <motion.div
              key="loading"
              role="status"
              aria-live="polite"
              variants={pageVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                padding: '40px 20px',
              }}
            >
              <div
                aria-hidden="true"
                style={{
                  position: 'relative',
                  width: '64px',
                  height: '64px',
                  marginBottom: '16px',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    borderRadius: '50%',
                    border: '4px solid var(--color-accent-glow)',
                  }}
                />
                <motion.div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    borderRadius: '50%',
                    border: '4px solid var(--color-accent)',
                    borderTopColor: 'transparent',
                  }}
                  animate={{ rotate: 360 }}
                  transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
                />
              </div>
              <motion.h2
                className="text-title"
                style={{ color: 'var(--color-ink)', marginTop: '8px', fontSize: '1.125rem' }}
                animate={{ opacity: [0.6, 1, 0.6] }}
                transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
              >
                {t('loading_title')}
              </motion.h2>
              <p style={{ fontSize: '0.875rem', color: 'var(--color-ink-muted)', marginTop: '4px' }}>
                {t('loading_desc')}
              </p>
            </motion.div>
          ) : appState === 'SURVEY' ? (
            <motion.div
              key="survey"
              variants={pageVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              style={{ flex: 1, display: 'flex', flexDirection: 'column' }}
            >
              <SurveyView
                draft={surveyDraft}
                onDraftChange={handleSurveyDraftChange}
                onSurveyComplete={handleSurveyComplete}
                onCreateRoom={handleCreateRoom}
                onJoinRoom={handleJoinRoom}
              />
            </motion.div>
          ) : appState === 'ARENA' ? (
            <motion.div
              key="arena"
              variants={pageVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              style={{ flex: 1, display: 'flex', flexDirection: 'column' }}
            >
              <Suspense fallback={<ViewLoadingFallback label={t('loading_view')} />}>
                <SwipeArena
                  locations={locations}
                  token={token}
                  roomId={currentRoomId}
                  memberCount={roomMemberCount}
                  roomMatch={roomMatch}
                  currentIndex={arenaIndex}
                  acceptedLocations={arenaAccepted}
                  passedLocations={arenaPasses}
                  sessionId={sessionId}
                  sessionStartMs={sessionStartMs}
                  onProgressChange={handleArenaProgressChange}
                  onComplete={handleArenaComplete}
                  onRoomMatch={handleRoomMatch}
                  onRestart={handleRestart}
                />
              </Suspense>
            </motion.div>
          ) : appState === 'VERDICT' ? (
            <motion.div
              key="verdict"
              variants={pageVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              style={{ flex: 1, display: 'flex', flexDirection: 'column' }}
            >
              <Suspense fallback={<ViewLoadingFallback label={t('loading_view')} />}>
                <ResultView
                  acceptedLocations={acceptedLocations}
                  sessionId={sessionId}
                  sessionStartMs={sessionStartMs}
                  swipeCount={sessionSwipeCount}
                  mode={currentRoomId ? 'room' : 'solo'}
                  onRestart={handleRestart}
                />
              </Suspense>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </main>

      {/* ── Floating Navigation Tab Bar ── */}
      <nav
        aria-label={t('primary_navigation')}
        style={{
          position: 'fixed',
          bottom: 'calc(20px + env(safe-area-inset-bottom, 0px))',
          left: '50%',
          transform: 'translateX(-50%)',
          width: 'calc(100% - 40px)',
          maxWidth: '440px',
          height: '60px',
          background: 'var(--color-glass)',
          backdropFilter: 'blur(20px)',
          border: '1px solid var(--color-glass-border)',
          borderRadius: '30px',
          boxShadow: 'var(--shadow-elevated)',
          display: 'flex',
          justifyContent: 'space-around',
          alignItems: 'center',
          padding: '0 10px',
          zIndex: 100,
        }}
      >
        {[
          { id: 'discover', label: t('swipe_arena'), icon: Compass },
          { id: 'community', label: t('community_feed'), icon: MessageSquare },
        ].map((tab) => {
          const isActive = currentTab === tab.id;
          const Icon = tab.icon;
          const showMatchDot = tab.id === 'discover' && Boolean(roomMatch) && !isActive;
          return (
            <button
              key={tab.id}
              id={`tab-${tab.id}`}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => handleSelectTab(tab.id)}
              style={{
                position: 'relative',
                minHeight: '44px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                padding: '10px 16px',
                borderRadius: '20px',
                border: 'none',
                background: isActive ? 'var(--color-accent)' : 'transparent',
                color: isActive ? '#ffffff' : 'var(--color-ink-muted)',
                cursor: 'pointer',
                transition: 'all 0.25s var(--ease-spring)',
                fontWeight: 700,
                fontSize: '0.875rem',
              }}
            >
              <Icon size={18} aria-hidden="true" />
              <span>{tab.label}</span>
              {showMatchDot && (
                <span
                  aria-label={t('room_match_ready')}
                  title={t('room_match_ready')}
                  style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    background: 'var(--color-accept)',
                    display: 'inline-block',
                  }}
                />
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
