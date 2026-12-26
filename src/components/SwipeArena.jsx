import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence, useMotionValue, useTransform } from 'motion/react';
import { useTranslation } from 'react-i18next';
import {
  Heart,
  X,
  Star,
  MapPin,
  Navigation,
  DollarSign,
  Users,
  Award,
  ExternalLink,
  Copy,
  Check,
  RotateCcw,
} from 'lucide-react';
import { API_BASE_URL as API_URL } from '../config/api';
import { trackEvent } from '../utils/telemetry';
import { authFetch } from '../utils/session';
import LiveRegion from './ui/LiveRegion';
import ProgressBar from './ui/ProgressBar';

function localizeCategory(category, t) {
  if (category === 'Heavy Meal') return t('category_heavy_meal');
  if (category === 'Caffeine') return t('category_caffeine');
  if (category === 'Vibe / Snack') return t('category_snack');
  return category || t('category_culinary');
}

function SwipeCard({ location, onSwipe, onMapsClick, isTop }) {
  const { t } = useTranslation();
  const [imgFailed, setImgFailed] = useState(false);
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-200, 200], [-18, 18]);
  const opacity = useTransform(x, [-200, -100, 0, 100, 200], [0.6, 1, 1, 1, 0.6]);
  const likeOpacity = useTransform(x, [10, 80], [0, 1]);
  const passOpacity = useTransform(x, [-10, -80], [0, 1]);

  const handleDragEnd = (_, info) => {
    if (info.offset.x > 100) {
      onSwipe('like');
    } else if (info.offset.x < -100) {
      onSwipe('pass');
    }
  };

  return (
    <motion.div
      style={{
        position: 'absolute',
        width: '100%',
        height: '100%',
        x: isTop ? x : 0,
        rotate: isTop ? rotate : 0,
        opacity: isTop ? opacity : 0.95,
        cursor: isTop ? 'grab' : 'default',
        touchAction: 'none',
      }}
      drag={isTop ? 'x' : false}
      dragConstraints={{ left: 0, right: 0 }}
      onDragEnd={handleDragEnd}
      whileTap={isTop ? { cursor: 'grabbing' } : undefined}
    >
      <div
        style={{
          width: '100%',
          height: '100%',
          background: 'var(--color-card-bg)',
          borderRadius: 'var(--radius-lg)',
          overflow: 'hidden',
          border: '1px solid var(--color-card-border)',
          boxShadow: 'var(--shadow-elevated)',
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
        }}
      >
        {/* Swipe Feedback Badges */}
        {isTop && (
          <>
            <motion.div
              aria-hidden="true"
              style={{
                position: 'absolute',
                top: '20px',
                right: '20px',
                padding: '6px 14px',
                borderRadius: 'var(--radius-full)',
                border: '2px solid var(--color-accept)',
                color: 'var(--color-accept)',
                fontWeight: 900,
                fontSize: '1.125rem',
                textTransform: 'uppercase',
                zIndex: 20,
                opacity: likeOpacity,
                background: 'rgba(255, 255, 255, 0.95)',
                pointerEvents: 'none',
              }}
            >
              {t('swipe_badge_like')}
            </motion.div>
            <motion.div
              aria-hidden="true"
              style={{
                position: 'absolute',
                top: '20px',
                left: '20px',
                padding: '6px 14px',
                borderRadius: 'var(--radius-full)',
                border: '2px solid var(--color-reject)',
                color: 'var(--color-reject)',
                fontWeight: 900,
                fontSize: '1.125rem',
                textTransform: 'uppercase',
                zIndex: 20,
                opacity: passOpacity,
                background: 'rgba(255, 255, 255, 0.95)',
                pointerEvents: 'none',
              }}
            >
              {t('swipe_badge_pass')}
            </motion.div>
          </>
        )}

        {/* Card Header / Image or Illustration */}
        <div
          style={{
            height: '44%',
            minHeight: '140px',
            maxHeight: '185px',
            background: 'linear-gradient(135deg, #D9531E 0%, #C43700 100%)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'flex-end',
            padding: '16px',
            position: 'relative',
          }}
        >
          {location.imageUrl && !imgFailed ? (
            <img
              src={location.imageUrl}
              alt={location.name}
              onError={() => setImgFailed(true)}
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
              }}
              referrerPolicy="no-referrer"
            />
          ) : (
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '4rem',
                opacity: 0.3,
              }}
            >
              🍜
            </div>
          )}

          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'linear-gradient(to top, rgba(0,0,0,0.75) 0%, rgba(0,0,0,0) 60%)',
            }}
          />

          <div style={{ position: 'relative', zIndex: 5, color: '#ffffff' }}>
            <span
              style={{
                background: 'rgba(0, 0, 0, 0.6)',
                backdropFilter: 'blur(8px)',
                padding: '4px 10px',
                borderRadius: 'var(--radius-full)',
                fontSize: '0.6875rem',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
              }}
            >
              {localizeCategory(location.category, t)}
            </span>
            <h3
              style={{
                fontFamily: 'var(--font-heading)',
                fontSize: '1.25rem',
                fontWeight: 800,
                color: '#ffffff',
                margin: '6px 0 0',
                lineHeight: 1.2,
                textShadow: '0 2px 4px rgba(0,0,0,0.35)',
              }}
            >
              {location.name}
            </h3>
          </div>
        </div>

        {/* Card Details Body */}
        <div style={{ padding: '16px', flex: 1, display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Metadata Chips */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {/* Rating */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                background: '#FEF3C7',
                color: '#92400E',
                padding: '4px 10px',
                borderRadius: 'var(--radius-full)',
                fontSize: '0.8125rem',
                fontWeight: 700,
              }}
            >
              <Star size={14} fill="#92400E" aria-hidden="true" />
              {location.rating ? location.rating.toFixed(1) : '4.5'}
            </div>

            {/* Distance */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                background: 'var(--color-canvas)',
                color: 'var(--color-ink)',
                padding: '4px 10px',
                borderRadius: 'var(--radius-full)',
                fontSize: '0.8125rem',
                fontWeight: 600,
                border: '1px solid var(--color-card-border)',
              }}
            >
              <Navigation size={12} color="var(--color-accent)" aria-hidden="true" />
              {typeof location.distanceKm === 'number' ? `${location.distanceKm.toFixed(1)} km` : location.distance}
            </div>

            {/* Budget */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '2px',
                background: 'var(--color-canvas)',
                color: 'var(--color-ink)',
                padding: '4px 10px',
                borderRadius: 'var(--radius-full)',
                fontSize: '0.8125rem',
                fontWeight: 600,
                border: '1px solid var(--color-card-border)',
              }}
            >
              <DollarSign size={12} color="var(--color-accent)" aria-hidden="true" />
              {location.budget === 'HIGH'
                ? t('budget_high')
                : location.budget === 'LOW'
                  ? t('budget_low')
                  : t('budget_med')}
            </div>
          </div>

          {/* Address */}
          {location.address && (
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px', marginTop: '4px' }}>
              <MapPin size={14} color="var(--color-ink-muted)" aria-hidden="true" style={{ marginTop: '3px', flexShrink: 0 }} />
              <p style={{ fontSize: '0.8125rem', color: 'var(--color-ink-muted)', margin: 0, lineHeight: 1.4 }}>
                {location.address}
              </p>
            </div>
          )}

          {/* External Map Link */}
          {location.mapsUrl && (
            <div style={{ marginTop: 'auto', paddingTop: '4px' }}>
              <a
                href={location.mapsUrl}
                target="_blank"
                rel="noreferrer"
                onClick={() => onMapsClick?.(location)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  minHeight: '40px',
                  padding: '6px 4px',
                  fontSize: '0.8125rem',
                  fontWeight: 700,
                  color: 'var(--color-accent)',
                  textDecoration: 'none',
                }}
              >
                {t('view_on_map')} <ExternalLink size={13} aria-hidden="true" />
              </a>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

export default function SwipeArena({
  locations = [],
  token: _token,
  roomId,
  memberCount = 1,
  roomMatch = null,
  currentIndex: controlledIndex,
  acceptedLocations: controlledAccepted,
  sessionId,
  sessionStartMs,
  onProgressChange,
  onComplete,
  onRoomMatch,
  onRestart,
}) {
  const { t } = useTranslation();

  // Internal fallbacks if rendered standalone
  const [localIndex, setLocalIndex] = useState(0);
  const [localAccepted, setLocalAccepted] = useState([]);
  const [localMatch, setLocalMatch] = useState(null);

  const currentIndex = controlledIndex ?? localIndex;
  const acceptedLocations = controlledAccepted ?? localAccepted;
  const activeMatch = roomMatch ?? localMatch;

  const [codeCopied, setCodeCopied] = useState(false);
  const [politeMessage, setPoliteMessage] = useState('');
  const [assertiveMessage, setAssertiveMessage] = useState('');

  const prevMemberCountRef = useRef(memberCount);
  const prevMatchIdRef = useRef(activeMatch?.id ?? null);
  const matchHeadingRef = useRef(null);

  const currentLoc = locations[currentIndex];
  const mode = roomId ? 'room' : 'solo';
  const isWaitingForRoomMatch = Boolean(roomId) && !activeMatch && locations.length > 0 && currentIndex >= locations.length;

  // Deduplicated member count announcement (only fires when count actually changes)
  useEffect(() => {
    if (roomId && memberCount !== prevMemberCountRef.current) {
      prevMemberCountRef.current = memberCount;
      const timer = setTimeout(() => {
        setPoliteMessage(t('room_members_announced', { count: memberCount }));
      }, 0);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [roomId, memberCount, t]);

  // Announce group match and move focus to the match heading
  useEffect(() => {
    const nextMatchId = activeMatch?.id ?? null;
    if (activeMatch && nextMatchId !== prevMatchIdRef.current) {
      prevMatchIdRef.current = nextMatchId;
      const timer = setTimeout(() => {
        setAssertiveMessage(t('consensus_announced', { name: activeMatch.name }));
        matchHeadingRef.current?.focus();
      }, 0);
      return () => clearTimeout(timer);
    }
    if (!activeMatch) {
      prevMatchIdRef.current = null;
    }
    return undefined;
  }, [activeMatch, t]);

  const handleCopyRoomCode = async () => {
    if (!roomId) return;
    try {
      await navigator.clipboard?.writeText?.(roomId);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
    setCodeCopied(true);
    setPoliteMessage(t('room_code_copied_announced', { code: roomId }));
    setTimeout(() => setCodeCopied(false), 2500);
  };

  const handleCardMapsClick = (loc) => {
    trackEvent(
      {
        session_id: sessionId,
        type: 'maps_click',
        mode,
        restaurant_id: loc.id,
        restaurant_name: loc.name,
        rank: loc.rank ?? currentIndex + 1,
        swipe_count: currentIndex,
        elapsed_ms: sessionStartMs ? Date.now() - sessionStartMs : undefined,
        source: 'arena',
      },
      { beacon: true }
    );
  };

  const handleSwipe = useCallback(
    async (action) => {
      if (!currentLoc) return;

      const swipeNumber = currentIndex + 1;

      if (action === 'like') {
        setPoliteMessage(t('swipe_announced_like', { name: currentLoc.name }));
      } else if (action === 'superlike') {
        setPoliteMessage(t('swipe_announced_superlike', { name: currentLoc.name }));
      } else {
        setPoliteMessage(t('swipe_announced_pass', { name: currentLoc.name }));
      }

      // Emit PM funnel swipe telemetry
      trackEvent({
        session_id: sessionId,
        type: 'swipe',
        mode,
        restaurant_id: currentLoc.id,
        restaurant_name: currentLoc.name,
        action,
        rank: currentLoc.rank ?? swipeNumber,
        swipe_count: swipeNumber,
        elapsed_ms: sessionStartMs ? Date.now() - sessionStartMs : undefined,
      });

      // Record swipe locally
      let nextAccepted = acceptedLocations;
      const isPass = action === 'pass';
      if (!isPass) {
        const taggedLoc = action === 'superlike' ? { ...currentLoc, superliked: true } : currentLoc;
        nextAccepted = [...acceptedLocations, taggedLoc];
      }

      const apiAction = isPass ? 'dislike' : 'like';
      const nextIndex = currentIndex + 1;

      if (onProgressChange) {
        onProgressChange({
          nextIndex,
          nextAccepted,
          passedLocation: isPass ? currentLoc : null,
        });
      } else {
        setLocalAccepted(nextAccepted);
        setLocalIndex(nextIndex);
      }

      // Record to server history asynchronously
      let matchedNow = false;
      try {
        authFetch(`${API_URL}/api/history/swipe`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            restaurant_id: currentLoc.id,
            restaurant_name: currentLoc.name,
            action: apiAction,
          }),
        }).catch(() => {});

        // If in Vibe Room, record room swipe
        if (roomId) {
          const roomRes = await authFetch(`${API_URL}/api/rooms/swipe`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              room_id: roomId,
              restaurant_id: currentLoc.id,
              action: apiAction,
            }),
          });

          if (roomRes.ok) {
            const roomData = await roomRes.json();
            if (roomData.match && roomData.restaurant) {
              matchedNow = true;
              setLocalMatch(roomData.restaurant);
              if (onRoomMatch) onRoomMatch(roomData.restaurant);
            }
          }
        }
      } catch (err) {
        console.warn('Swipe sync error:', err);
      }

      // Only transition to solo Verdict at deck end when NOT in an active Vibe Room
      if (nextIndex >= locations.length && !roomId && !matchedNow) {
        onComplete?.(nextAccepted, nextIndex);
      }
    },
    [
      currentLoc,
      currentIndex,
      acceptedLocations,
      locations.length,
      mode,
      roomId,
      sessionId,
      sessionStartMs,
      onProgressChange,
      onRoomMatch,
      onComplete,
      t,
    ]
  );

  // Keyboard shortcuts (ArrowLeft = Pass, ArrowRight = Like) active only while mounted on card view
  useEffect(() => {
    if (!currentLoc || activeMatch || isWaitingForRoomMatch) return undefined;

    const handleKeyDown = (e) => {
      const tag = e.target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleSwipe('pass');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleSwipe('like');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentLoc, activeMatch, isWaitingForRoomMatch, handleSwipe]);

  // Escape key dismisses/proceeds from Vibe Room consensus modal
  useEffect(() => {
    if (!activeMatch) return undefined;
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        setLocalMatch(null);
        onComplete?.([activeMatch], Math.min(currentIndex + 1, locations.length));
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [activeMatch, currentIndex, locations.length, onComplete]);

  const displayedCardNumber = Math.min(currentIndex + 1, Math.max(locations.length, 1));

  return (
    <div
      style={{
        padding: '8px 20px 28px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        flex: 1,
        position: 'relative',
      }}
    >
      {/* Persistent ARIA Live Regions — always mounted across swipes, waiting view, and match modal */}
      <LiveRegion id="arena-polite-status" message={politeMessage} politeness="polite" />
      <LiveRegion id="arena-assertive-alert" message={assertiveMessage} politeness="assertive" />

      {/* Vibe Room Header Pill if active */}
      {roomId && (
        <div
          style={{
            background: 'var(--color-accent-glow)',
            border: '1px solid var(--color-accent)',
            color: 'var(--color-accent)',
            padding: '5px 12px',
            borderRadius: 'var(--radius-full)',
            fontSize: '0.75rem',
            fontWeight: 800,
            marginBottom: '10px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
            justifyContent: 'center',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <Users size={14} aria-hidden="true" />
            {t('room_badge')}: {roomId}
          </span>
          <span>{t('room_members_count', { count: memberCount })}</span>
          <button
            id="btn-copy-room-code"
            type="button"
            onClick={handleCopyRoomCode}
            style={{
              background: '#ffffff',
              border: '1px solid var(--color-accent)',
              color: 'var(--color-accent)',
              borderRadius: 'var(--radius-full)',
              minHeight: '32px',
              padding: '4px 10px',
              fontSize: '0.75rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            {codeCopied ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
            {codeCopied ? t('room_code_copied') : t('copy_room_code')}
          </button>
        </div>
      )}

      {/* Vibe Room Waiting View (when local user finishes deck before group match) */}
      {isWaitingForRoomMatch ? (
        <div
          id="vibe-room-waiting"
          role="status"
          aria-live="polite"
          style={{
            width: '100%',
            background: 'var(--color-card-bg)',
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--color-card-border)',
            boxShadow: 'var(--shadow-card)',
            padding: '28px 20px',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '14px',
            marginTop: '12px',
          }}
        >
          <div
            aria-hidden="true"
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '50%',
              background: 'var(--color-accent-glow)',
              color: 'var(--color-accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Users size={28} />
          </div>
          <h2
            style={{
              fontFamily: 'var(--font-heading)',
              fontSize: '1.25rem',
              fontWeight: 800,
              color: 'var(--color-ink)',
              margin: 0,
            }}
          >
            {t('room_waiting_title')}
          </h2>
          <p style={{ fontSize: '0.875rem', color: 'var(--color-ink-muted)', margin: 0, lineHeight: 1.5 }}>
            {t('room_waiting_desc')}
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', width: '100%', marginTop: '8px' }}>
            <button
              id="btn-view-solo-picks"
              type="button"
              onClick={() => onComplete?.(acceptedLocations, locations.length)}
              style={{
                width: '100%',
                padding: '12px 16px',
                borderRadius: 'var(--radius-full)',
                background: 'var(--color-accent)',
                color: '#ffffff',
                fontWeight: 700,
                fontSize: '0.875rem',
                border: 'none',
                cursor: 'pointer',
              }}
            >
              {t('room_view_solo_picks')}
            </button>
            <button
              id="btn-leave-room"
              type="button"
              onClick={() => onRestart?.()}
              style={{
                width: '100%',
                padding: '12px 16px',
                borderRadius: 'var(--radius-full)',
                background: 'var(--color-canvas)',
                color: 'var(--color-ink)',
                fontWeight: 700,
                fontSize: '0.875rem',
                border: '1px solid var(--color-card-border)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
              }}
            >
              <RotateCcw size={15} aria-hidden="true" />
              {t('room_leave_btn')}
            </button>
          </div>
        </div>
      ) : locations.length > 0 && currentIndex < locations.length ? (
        <>
          {/* Progress & Counter */}
          <div
            style={{
              width: '100%',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '10px',
            }}
          >
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-ink-muted)' }}>
              {displayedCardNumber} / {locations.length} {t('remaining')}
            </span>
            <ProgressBar
              value={displayedCardNumber}
              min={0}
              max={locations.length}
              label={t('swipe_progress_label')}
              valueText={t('swipe_progress_value', {
                current: displayedCardNumber,
                total: locations.length,
              })}
              trackStyle={{
                flex: 1,
                height: '6px',
                background: 'var(--color-card-border)',
                borderRadius: 'var(--radius-full)',
                margin: '0 12px',
                overflow: 'hidden',
              }}
              fillStyle={{
                height: '100%',
                background: 'var(--color-accent)',
                transition: 'width 0.3s ease',
              }}
            />
          </div>

          {/* Card Arena Container */}
          <div
            style={{
              position: 'relative',
              width: '100%',
              maxWidth: '360px',
              height: 'clamp(320px, 48dvh, 420px)',
              margin: '0 auto',
            }}
          >
            <AnimatePresence>
              {locations
                .slice(currentIndex, currentIndex + 2)
                .reverse()
                .map((loc, idx, arr) => {
                  const isTop = idx === arr.length - 1;
                  return (
                    <SwipeCard
                      key={loc.id}
                      location={loc}
                      isTop={isTop}
                      onSwipe={handleSwipe}
                      onMapsClick={handleCardMapsClick}
                    />
                  );
                })}
            </AnimatePresence>
          </div>

          {/* Action Controls (Pass / Superlike / Like) */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '20px',
              marginTop: '20px',
            }}
          >
            {/* Pass Button */}
            <motion.button
              id="btn-swipe-pass"
              type="button"
              aria-label={t('pass')}
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              onClick={() => handleSwipe('pass')}
              style={{
                width: '56px',
                height: '56px',
                borderRadius: '50%',
                background: '#ffffff',
                border: '2px solid var(--color-reject)',
                color: 'var(--color-reject)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                boxShadow: '0 4px 16px rgba(200, 30, 30, 0.2)',
              }}
              title={t('pass')}
            >
              <X size={24} strokeWidth={2.5} aria-hidden="true" />
            </motion.button>

            {/* Superlike Button */}
            <motion.button
              id="btn-swipe-superlike"
              type="button"
              aria-label={t('superlike')}
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              onClick={() => handleSwipe('superlike')}
              style={{
                width: '46px',
                height: '46px',
                borderRadius: '50%',
                background: '#ffffff',
                border: '2px solid #B45309',
                color: '#B45309',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                boxShadow: '0 4px 14px rgba(180, 83, 9, 0.2)',
              }}
              title={t('superlike')}
            >
              <Star size={20} fill="#B45309" aria-hidden="true" />
            </motion.button>

            {/* Like Button */}
            <motion.button
              id="btn-swipe-like"
              type="button"
              aria-label={t('like')}
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              onClick={() => handleSwipe('like')}
              style={{
                width: '56px',
                height: '56px',
                borderRadius: '50%',
                background: 'var(--color-accent)',
                border: 'none',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                boxShadow: '0 6px 20px rgba(196, 55, 0, 0.35)',
              }}
              title={t('like')}
            >
              <Heart size={26} strokeWidth={2.5} fill="#ffffff" aria-hidden="true" />
            </motion.button>
          </div>

          <p
            style={{
              fontSize: '0.75rem',
              color: 'var(--color-ink-subtle)',
              marginTop: '12px',
              textAlign: 'center',
            }}
          >
            {t('swipe_hint')}
          </p>
        </>
      ) : null}

      {/* Consensus Match Modal for Vibe Rooms */}
      <AnimatePresence>
        {activeMatch && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="match-modal-heading"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(0,0,0,0.65)',
              backdropFilter: 'blur(6px)',
              zIndex: 999,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '20px',
            }}
          >
            <div
              style={{
                background: '#ffffff',
                borderRadius: 'var(--radius-lg)',
                padding: '24px',
                maxWidth: '360px',
                width: '100%',
                textAlign: 'center',
                boxShadow: 'var(--shadow-elevated)',
              }}
            >
              <Award size={48} color="var(--color-accent)" aria-hidden="true" style={{ margin: '0 auto 12px' }} />
              <h2
                id="match-modal-heading"
                ref={matchHeadingRef}
                tabIndex={-1}
                style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--color-ink)' }}
              >
                {t('consensus_found')}
              </h2>
              <p style={{ fontSize: '0.875rem', color: 'var(--color-ink-muted)', marginTop: '6px' }}>
                {t('consensus_desc')}
              </p>
              <div
                style={{
                  margin: '16px 0',
                  padding: '12px',
                  background: 'var(--color-canvas)',
                  borderRadius: 'var(--radius-md)',
                  fontWeight: 700,
                  color: 'var(--color-accent)',
                }}
              >
                {activeMatch.name}
              </div>
              <button
                type="button"
                onClick={() => {
                  setLocalMatch(null);
                  onComplete?.([activeMatch], Math.min(currentIndex + 1, locations.length));
                }}
                style={{
                  width: '100%',
                  padding: '12px',
                  borderRadius: 'var(--radius-full)',
                  background: 'var(--color-accent)',
                  color: '#ffffff',
                  fontWeight: 700,
                  border: 'none',
                  cursor: 'pointer',
                }}
              >
                {t('view_match')}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
