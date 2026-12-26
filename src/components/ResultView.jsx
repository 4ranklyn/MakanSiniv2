import { useState } from 'react';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { ExternalLink, RotateCcw, Share2, Star, Navigation, DollarSign, MapPin, Check } from 'lucide-react';
import { trackEvent } from '../utils/telemetry';
import LiveRegion from './ui/LiveRegion';

function localizeCategory(category, t) {
  if (category === 'Heavy Meal') return t('category_heavy_meal');
  if (category === 'Caffeine') return t('category_caffeine');
  if (category === 'Vibe / Snack') return t('category_snack');
  return category || t('category_culinary');
}

export default function ResultView({
  acceptedLocations = [],
  sessionId,
  sessionStartMs,
  swipeCount = 0,
  mode = 'solo',
  onRestart,
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  const getRankBadge = (index) => {
    if (index === 0) return { label: t('rank_1'), bg: '#FEF3C7', color: '#92400E', border: '#F59E0B' };
    if (index === 1) return { label: t('rank_2'), bg: '#F3F4F6', color: '#374151', border: '#9CA3AF' };
    return { label: t('rank_3'), bg: '#FFEDD5', color: '#9A3412', border: '#FB923C' };
  };

  const handleShare = async () => {
    trackEvent({
      session_id: sessionId,
      type: 'share_verdict',
      mode,
      swipe_count: swipeCount,
      elapsed_ms: sessionStartMs ? Date.now() - sessionStartMs : undefined,
    });
    const text = acceptedLocations.map((loc, i) => `${i + 1}. ${loc.name} (${loc.rating}⭐)`).join('\n');
    const shareData = {
      title: t('share_title'),
      text: `${t('share_text_header')}\n${text}\n\n${t('share_text_footer')}`,
      url: window.location.href,
    };

    if (navigator.share) {
      try {
        await navigator.share(shareData);
      } catch {
        // User cancelled or unsupported
      }
    } else {
      navigator.clipboard?.writeText?.(shareData.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  return (
    <div style={{ padding: '16px 20px 28px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <LiveRegion message={copied ? t('copied') : ''} politeness="polite" />

      {/* ── Headline ── */}
      <div style={{ textAlign: 'center', margin: '8px 0 4px' }}>
        <h2
          style={{
            fontFamily: 'var(--font-heading)',
            fontSize: '1.5rem',
            fontWeight: 800,
            color: 'var(--color-ink)',
            letterSpacing: '-0.02em',
          }}
        >
          {t('verdict_title')}
        </h2>
        <p style={{ fontSize: '0.875rem', color: 'var(--color-ink-muted)', marginTop: '4px' }}>
          {t('verdict_subtitle')}
        </p>
      </div>

      {/* ── List of Results ── */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {acceptedLocations.length === 0 ? (
          <div
            style={{
              background: 'var(--color-card-bg)',
              borderRadius: 'var(--radius-lg)',
              padding: '32px 20px',
              textAlign: 'center',
              border: '1px solid var(--color-card-border)',
            }}
          >
            <p style={{ color: 'var(--color-ink-muted)', fontSize: '0.9375rem' }}>
              {t('no_verdict_matches')}
            </p>
          </div>
        ) : (
          acceptedLocations.map((loc, index) => {
            const rank = getRankBadge(index);
            const mapsUrl =
              loc.mapsUrl ||
              `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(loc.name + ' ' + (loc.address || ''))}`;

            return (
              <motion.div
                key={loc.id || index}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.1, duration: 0.4 }}
                style={{
                  background: 'var(--color-card-bg)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '18px',
                  border: index === 0 ? '2px solid var(--color-accent)' : '1px solid var(--color-card-border)',
                  boxShadow: index === 0 ? 'var(--shadow-elevated)' : 'var(--shadow-card)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                  position: 'relative',
                }}
              >
                {/* Rank Badge */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span
                    style={{
                      background: rank.bg,
                      color: rank.color,
                      border: `1px solid ${rank.border}`,
                      padding: '4px 10px',
                      borderRadius: 'var(--radius-full)',
                      fontSize: '0.75rem',
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      letterSpacing: '0.04em',
                    }}
                  >
                    {rank.label}
                  </span>

                  <span
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--color-ink-muted)',
                      fontWeight: 600,
                    }}
                  >
                    {localizeCategory(loc.category, t)}
                  </span>
                </div>

                {/* Restaurant Name */}
                <div>
                  <h3
                    style={{
                      fontFamily: 'var(--font-heading)',
                      fontSize: '1.25rem',
                      fontWeight: 800,
                      color: 'var(--color-ink)',
                      margin: '2px 0 0',
                    }}
                  >
                    {loc.name}
                  </h3>
                </div>

                {/* Details Badges */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {/* Rating */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      background: '#FEF3C7',
                      color: '#92400E',
                      padding: '4px 8px',
                      borderRadius: 'var(--radius-md)',
                      fontSize: '0.8125rem',
                      fontWeight: 700,
                    }}
                  >
                    <Star size={14} fill="#92400E" aria-hidden="true" />
                    {loc.rating ? loc.rating.toFixed(1) : '4.5'}
                  </div>

                  {/* Distance */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      background: 'var(--color-canvas)',
                      color: 'var(--color-ink)',
                      padding: '4px 8px',
                      borderRadius: 'var(--radius-md)',
                      fontSize: '0.8125rem',
                      fontWeight: 600,
                      border: '1px solid var(--color-card-border)',
                    }}
                  >
                    <Navigation size={12} color="var(--color-accent)" aria-hidden="true" />
                    {typeof loc.distanceKm === 'number' ? `${loc.distanceKm.toFixed(1)} km` : loc.distance}
                  </div>

                  {/* Budget */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '2px',
                      background: 'var(--color-canvas)',
                      color: 'var(--color-ink)',
                      padding: '4px 8px',
                      borderRadius: 'var(--radius-md)',
                      fontSize: '0.8125rem',
                      fontWeight: 600,
                      border: '1px solid var(--color-card-border)',
                    }}
                  >
                    <DollarSign size={12} color="var(--color-accent)" aria-hidden="true" />
                    {loc.budget === 'HIGH'
                      ? t('budget_high_short')
                      : loc.budget === 'LOW'
                        ? t('budget_low_short')
                        : t('budget_med_short')}
                  </div>
                </div>

                {/* Address */}
                {loc.address && (
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
                    <MapPin size={14} color="var(--color-ink-muted)" aria-hidden="true" style={{ marginTop: '2px', flexShrink: 0 }} />
                    <p style={{ fontSize: '0.8125rem', color: 'var(--color-ink-muted)', margin: 0, lineHeight: 1.4 }}>
                      {loc.address}
                    </p>
                  </div>
                )}

                {/* Maps CTA Button */}
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() =>
                    trackEvent(
                      {
                        session_id: sessionId,
                        type: 'maps_click',
                        mode,
                        restaurant_id: loc.id,
                        restaurant_name: loc.name,
                        rank: loc.rank ?? index + 1,
                        swipe_count: swipeCount,
                        elapsed_ms: sessionStartMs ? Date.now() - sessionStartMs : undefined,
                        source: 'verdict',
                      },
                      { beacon: true }
                    )
                  }
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                    padding: '10px 14px',
                    borderRadius: 'var(--radius-full)',
                    background: index === 0 ? 'var(--color-accent)' : 'var(--color-canvas)',
                    color: index === 0 ? '#ffffff' : 'var(--color-ink)',
                    border: index === 0 ? 'none' : '1px solid var(--color-card-border)',
                    fontSize: '0.8125rem',
                    fontWeight: 700,
                    textDecoration: 'none',
                    marginTop: '4px',
                    transition: 'all 0.2s ease',
                  }}
                >
                  <Navigation size={14} aria-hidden="true" />
                  {t('open_maps')}
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
              </motion.div>
            );
          })
        )}
      </div>

      {/* ── Action Buttons Footer ── */}
      <div style={{ display: 'flex', gap: '10px', marginTop: '8px' }}>
        <button
          id="btn-restart"
          type="button"
          onClick={onRestart}
          style={{
            flex: 1,
            padding: '14px 18px',
            borderRadius: 'var(--radius-full)',
            background: 'var(--color-canvas)',
            border: '1.5px solid var(--color-card-border)',
            color: 'var(--color-ink)',
            fontSize: '0.875rem',
            fontWeight: 800,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            boxShadow: 'var(--shadow-card)',
          }}
        >
          <RotateCcw size={16} aria-hidden="true" />
          {t('restart_protocol')}
        </button>

        <button
          id="btn-share"
          type="button"
          onClick={handleShare}
          style={{
            padding: '14px 20px',
            borderRadius: 'var(--radius-full)',
            background: copied ? 'var(--color-accept)' : 'var(--color-card-bg)',
            border: '1.5px solid var(--color-card-border)',
            color: copied ? '#ffffff' : 'var(--color-ink)',
            fontSize: '0.875rem',
            fontWeight: 800,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            boxShadow: 'var(--shadow-card)',
            transition: 'all 0.2s ease',
          }}
        >
          {copied ? <Check size={16} aria-hidden="true" /> : <Share2 size={16} aria-hidden="true" />}
          {copied ? t('copied') : t('share_verdict')}
        </button>
      </div>
    </div>
  );
}
