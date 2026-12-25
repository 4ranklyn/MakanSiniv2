import { useState } from 'react';
import { motion, AnimatePresence, useMotionValue, useTransform } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { Heart, X, Star, MapPin, Navigation, DollarSign, Users, Award, ExternalLink } from 'lucide-react';
import { API_BASE_URL as API_URL } from '../config/api';
import { trackEvent } from '../utils/telemetry';

function SwipeCard({ location, onSwipe, onMapsClick, isTop }) {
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
              style={{
                position: 'absolute',
                top: '20px',
                right: '20px',
                padding: '6px 14px',
                borderRadius: 'var(--radius-full)',
                border: '2px solid #10B981',
                color: '#10B981',
                fontWeight: 900,
                fontSize: '1.125rem',
                textTransform: 'uppercase',
                zIndex: 20,
                opacity: likeOpacity,
                background: 'rgba(255, 255, 255, 0.9)',
                pointerEvents: 'none',
              }}
            >
              SUKA ❤️
            </motion.div>
            <motion.div
              style={{
                position: 'absolute',
                top: '20px',
                left: '20px',
                padding: '6px 14px',
                borderRadius: 'var(--radius-full)',
                border: '2px solid var(--color-reject)',
                color: varColorReject(),
                fontWeight: 900,
                fontSize: '1.125rem',
                textTransform: 'uppercase',
                zIndex: 20,
                opacity: passOpacity,
                background: 'rgba(255, 255, 255, 0.9)',
                pointerEvents: 'none',
              }}
            >
              LEWATI ✖️
            </motion.div>
          </>
        )}

        {/* Card Header / Image or Illustration */}
        <div
          style={{
            height: '180px',
            background: 'linear-gradient(135deg, #FF6B35 0%, #FF4D00 100%)',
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
              background: 'linear-gradient(to top, rgba(0,0,0,0.7) 0%, rgba(0,0,0,0) 60%)',
            }}
          />

          <div style={{ position: 'relative', zIndex: 5, color: '#ffffff' }}>
            <span
              style={{
                background: 'rgba(0, 0, 0, 0.5)',
                backdropFilter: 'blur(8px)',
                padding: '4px 10px',
                borderRadius: 'var(--radius-full)',
                fontSize: '0.6875rem',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
              }}
            >
              {location.category || 'Kuliner'}
            </span>
            <h3
              style={{
                fontFamily: 'var(--font-heading)',
                fontSize: '1.25rem',
                fontWeight: 800,
                color: '#ffffff',
                margin: '6px 0 0',
                lineHeight: 1.2,
                textShadow: '0 2px 4px rgba(0,0,0,0.3)',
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
                color: '#D97706',
                padding: '4px 10px',
                borderRadius: 'var(--radius-full)',
                fontSize: '0.8125rem',
                fontWeight: 700,
              }}
            >
              <Star size={14} fill="#D97706" />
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
              <Navigation size={12} color="var(--color-accent)" />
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
              <DollarSign size={12} color="var(--color-accent)" />
              {location.budget === 'HIGH' ? 'Mewah ($$$)' : location.budget === 'LOW' ? 'Hemat ($)' : 'Standar ($$)'}
            </div>
          </div>

          {/* Address */}
          {location.address && (
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px', marginTop: '4px' }}>
              <MapPin size={14} color="var(--color-ink-muted)" style={{ marginTop: '3px', flexShrink: 0 }} />
              <p style={{ fontSize: '0.8125rem', color: 'var(--color-ink-muted)', margin: 0, lineHeight: 1.4 }}>
                {location.address}
              </p>
            </div>
          )}

          {/* External Map Link */}
          {location.mapsUrl && (
            <div style={{ marginTop: 'auto', paddingTop: '8px' }}>
              <a
                href={location.mapsUrl}
                target="_blank"
                rel="noreferrer"
                onClick={() => onMapsClick?.(location)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  color: 'var(--color-accent)',
                  textDecoration: 'none',
                }}
              >
                Lihat di Peta <ExternalLink size={12} />
              </a>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

function varColorReject() {
  return '#EF4444';
}

export default function SwipeArena({
  locations = [],
  token,
  roomId,
  sessionId,
  sessionStartMs,
  onComplete,
  onRoomMatch,
}) {
  const { t } = useTranslation();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [acceptedLocations, setAcceptedLocations] = useState([]);
  const [consensusMatch, setConsensusMatch] = useState(null);

  const currentLoc = locations[currentIndex];
  const mode = roomId ? 'room' : 'solo';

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

  const handleSwipe = async (action) => {
    if (!currentLoc) return;

    const swipeNumber = currentIndex + 1;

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
    if (action === 'like' || action === 'superlike') {
      nextAccepted = [...acceptedLocations, currentLoc];
      setAcceptedLocations(nextAccepted);
    }

    // Record to server history asynchronously
    try {
      fetch(`${API_URL}/api/history/swipe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          restaurant_id: currentLoc.id,
          restaurant_name: currentLoc.name,
          action: action === 'superlike' ? 'like' : action,
        }),
      }).catch(() => {});

      // If in Vibe Room, record room swipe
      if (roomId) {
        const roomRes = await fetch(`${API_URL}/api/rooms/swipe`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            room_id: roomId,
            restaurant_id: currentLoc.id,
            action,
          }),
        });

        if (roomRes.ok) {
          const roomData = await roomRes.json();
          if (roomData.match && roomData.restaurant) {
            setConsensusMatch(roomData.restaurant);
            if (onRoomMatch) onRoomMatch(roomData.restaurant);
          }
        }
      }
    } catch (err) {
      console.warn('Swipe sync error:', err);
    }

    const nextIndex = currentIndex + 1;
    if (nextIndex >= locations.length) {
      onComplete(nextAccepted, nextIndex);
    } else {
      setCurrentIndex(nextIndex);
    }
  };

  if (locations.length === 0 || currentIndex >= locations.length) {
    return null;
  }

  return (
    <div
      style={{
        padding: '8px 20px 20px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        flex: 1,
        position: 'relative',
      }}
    >
      {/* Vibe Room Header Pill if active */}
      {roomId && (
        <div
          style={{
            background: 'var(--color-accent-glow)',
            border: '1px solid var(--color-accent)',
            color: 'var(--color-accent)',
            padding: '4px 14px',
            borderRadius: 'var(--radius-full)',
            fontSize: '0.75rem',
            fontWeight: 800,
            marginBottom: '8px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <Users size={14} />
          {t('room_badge')}: {roomId}
        </div>
      )}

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
          {currentIndex + 1} / {locations.length} {t('remaining')}
        </span>
        <div
          style={{
            flex: 1,
            height: '4px',
            background: 'var(--color-card-border)',
            borderRadius: 'var(--radius-full)',
            margin: '0 12px',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              height: '100%',
              width: `${((currentIndex + 1) / locations.length) * 100}%`,
              background: 'var(--color-accent)',
              transition: 'width 0.3s ease',
            }}
          />
        </div>
      </div>

      {/* Card Arena Container */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: '360px',
          height: '400px',
          margin: '0 auto',
        }}
      >
        <AnimatePresence>
          {locations.slice(currentIndex, currentIndex + 2).reverse().map((loc, idx, arr) => {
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
            boxShadow: '0 4px 16px rgba(239, 68, 68, 0.2)',
          }}
          title={t('pass')}
        >
          <X size={24} strokeWidth={2.5} />
        </motion.button>

        {/* Superlike Button */}
        <motion.button
          id="btn-swipe-superlike"
          type="button"
          whileHover={{ scale: 1.1 }}
          whileTap={{ scale: 0.9 }}
          onClick={() => handleSwipe('superlike')}
          style={{
            width: '46px',
            height: '46px',
            borderRadius: '50%',
            background: '#ffffff',
            border: '2px solid #F59E0B',
            color: '#F59E0B',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            boxShadow: '0 4px 14px rgba(245, 158, 11, 0.2)',
          }}
          title={t('superlike')}
        >
          <Star size={20} fill="#F59E0B" />
        </motion.button>

        {/* Like Button */}
        <motion.button
          id="btn-swipe-like"
          type="button"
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
            boxShadow: '0 6px 20px rgba(255, 77, 0, 0.4)',
          }}
          title={t('like')}
        >
          <Heart size={26} strokeWidth={2.5} fill="#ffffff" />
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

      {/* Consensus Match Modal for Vibe Rooms */}
      <AnimatePresence>
        {consensusMatch && (
          <motion.div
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
              <Award size={48} color="var(--color-accent)" style={{ margin: '0 auto 12px' }} />
              <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--color-ink)' }}>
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
                🍜 {consensusMatch.name}
              </div>
              <button
                type="button"
                onClick={() => {
                  setConsensusMatch(null);
                  onComplete([consensusMatch], currentIndex + 1);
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
