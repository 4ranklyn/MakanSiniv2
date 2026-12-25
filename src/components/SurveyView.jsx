import { useState } from 'react';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { Compass, Users, Sparkles, Navigation, DollarSign, ArrowRight } from 'lucide-react';

export default function SurveyView({ onSurveyComplete, onCreateRoom, onJoinRoom }) {
  const { t } = useTranslation();

  const [craving, setCraving] = useState('');
  const [maxDistance, setMaxDistance] = useState(5.0);
  const [priceLevels, setPriceLevels] = useState([1, 2]);
  const [roomCode, setRoomCode] = useState('');
  const [showRoomModal, setShowRoomModal] = useState(false);

  const quickMoods = [
    { label: t('mood_warm'), value: 'makanan berkuah hangat soto sup bakso' },
    { label: t('mood_spicy'), value: 'makanan pedas ayam geprek sambal' },
    { label: t('mood_coffee'), value: 'kopi susu cafe nongkrong santai' },
    { label: t('mood_budget'), value: 'makanan murah hemat angkringan warung' },
    { label: t('mood_sweet'), value: 'dessert manis roti martabak es' },
  ];

  const distanceOptions = [
    { label: t('walk'), value: 1.5 },
    { label: t('ride'), value: 5.0 },
    { label: t('explore'), value: 15.0 },
  ];

  const priceOptions = [
    { label: t('budget_low'), value: 1 },
    { label: t('budget_med'), value: 2 },
    { label: t('budget_high'), value: 3 },
  ];

  const handleTogglePrice = (val) => {
    setPriceLevels((prev) => {
      if (prev.includes(val)) {
        if (prev.length === 1) return prev; // keep at least one
        return prev.filter((p) => p !== val);
      }
      return [...prev, val].sort();
    });
  };

  const handleStartSolo = (e) => {
    e?.preventDefault();
    onSurveyComplete({
      craving: craving.trim() || 'rekomendasi makanan enak terpopuler',
      max_distance: maxDistance,
      price_levels: priceLevels,
    });
  };

  const handleCreateVibeRoom = () => {
    onCreateRoom({
      craving: craving.trim() || 'makanan enak favorit bersama',
      max_distance: maxDistance,
      price_levels: priceLevels,
    });
  };

  const handleJoinVibeRoom = (e) => {
    e?.preventDefault();
    if (!roomCode.trim()) return;
    onJoinRoom(roomCode.trim().toUpperCase());
  };

  return (
    <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* ── Headline & Prompt ── */}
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
          {t('craving_title')}
        </h2>
        <p style={{ fontSize: '0.875rem', color: 'var(--color-ink-muted)', marginTop: '4px' }}>
          {t('survey_headline')}
        </p>
      </div>

      {/* ── Main Craving Input Card ── */}
      <div
        style={{
          background: 'var(--color-card-bg)',
          borderRadius: 'var(--radius-lg)',
          padding: '18px',
          border: '1px solid var(--color-card-border)',
          boxShadow: 'var(--shadow-card)',
        }}
      >
        <div style={{ position: 'relative' }}>
          <textarea
            id="craving-input"
            value={craving}
            onChange={(e) => setCraving(e.target.value)}
            placeholder={t('craving_placeholder')}
            rows={2}
            style={{
              width: '100%',
              padding: '12px 14px',
              fontSize: '0.9375rem',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-card-border)',
              background: 'var(--color-canvas)',
              color: 'var(--color-ink)',
              resize: 'none',
              outline: 'none',
              fontFamily: 'var(--font-body)',
              boxSizing: 'border-box',
            }}
          />
        </div>

        {/* Quick Mood Chips */}
        <div style={{ marginTop: '12px' }}>
          <div
            style={{
              fontSize: '0.75rem',
              fontWeight: 700,
              color: 'var(--color-ink-muted)',
              marginBottom: '8px',
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
            }}
          >
            {t('quick_moods')}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {quickMoods.map((mood, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setCraving(mood.value)}
                style={{
                  background: craving === mood.value ? 'var(--color-accent-glow)' : 'var(--color-canvas)',
                  border: craving === mood.value ? '1px solid var(--color-accent)' : '1px solid var(--color-card-border)',
                  color: craving === mood.value ? 'var(--color-accent)' : 'var(--color-ink)',
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-full)',
                  fontSize: '0.8125rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                  whiteSpace: 'nowrap',
                }}
              >
                {mood.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── Distance & Budget Filters ── */}
      <div
        style={{
          background: 'var(--color-card-bg)',
          borderRadius: 'var(--radius-lg)',
          padding: '18px',
          border: '1px solid var(--color-card-border)',
          boxShadow: 'var(--shadow-card)',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        {/* Distance Selector */}
        <div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '0.8125rem',
              fontWeight: 700,
              color: 'var(--color-ink)',
              marginBottom: '8px',
            }}
          >
            <Navigation size={14} color="var(--color-accent)" />
            {t('distance_title')}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
            {distanceOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setMaxDistance(opt.value)}
                style={{
                  padding: '10px 8px',
                  borderRadius: 'var(--radius-md)',
                  border: maxDistance === opt.value ? '1.5px solid var(--color-accent)' : '1px solid var(--color-card-border)',
                  background: maxDistance === opt.value ? 'var(--color-accent-glow)' : 'var(--color-canvas)',
                  color: maxDistance === opt.value ? 'var(--color-accent)' : 'var(--color-ink)',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  textAlign: 'center',
                  transition: 'all 0.2s ease',
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Budget Selector */}
        <div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '0.8125rem',
              fontWeight: 700,
              color: 'var(--color-ink)',
              marginBottom: '8px',
            }}
          >
            <DollarSign size={14} color="var(--color-accent)" />
            {t('budget_title')}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
            {priceOptions.map((opt) => {
              const selected = priceLevels.includes(opt.value);
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleTogglePrice(opt.value)}
                  style={{
                    padding: '10px 8px',
                    borderRadius: 'var(--radius-md)',
                    border: selected ? '1.5px solid var(--color-accent)' : '1px solid var(--color-card-border)',
                    background: selected ? 'var(--color-accent-glow)' : 'var(--color-canvas)',
                    color: selected ? 'var(--color-accent)' : 'var(--color-ink)',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    textAlign: 'center',
                    transition: 'all 0.2s ease',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Primary Action Button (Solo Mode) ── */}
      <motion.button
        id="btn-start-solo"
        type="button"
        whileTap={{ scale: 0.98 }}
        onClick={handleStartSolo}
        style={{
          width: '100%',
          padding: '16px 24px',
          borderRadius: 'var(--radius-full)',
          background: 'var(--color-accent)',
          color: '#ffffff',
          fontSize: '1rem',
          fontWeight: 800,
          border: 'none',
          cursor: 'pointer',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          gap: '8px',
          boxShadow: '0 8px 24px rgba(255, 77, 0, 0.35)',
          letterSpacing: '-0.01em',
        }}
      >
        <Compass size={20} />
        {t('solo_mode_btn')}
      </motion.button>

      {/* ── Vibe Room Collaboration Section ── */}
      <div
        style={{
          background: 'var(--color-card-bg)',
          borderRadius: 'var(--radius-lg)',
          padding: '16px 18px',
          border: '1px dashed var(--color-card-border)',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Users size={18} color="var(--color-accent)" />
          <h3 style={{ fontSize: '0.9375rem', fontWeight: 700, color: 'var(--color-ink)', margin: 0 }}>
            {t('vibe_room_title')}
          </h3>
        </div>
        <p style={{ fontSize: '0.8125rem', color: 'var(--color-ink-muted)', margin: 0 }}>
          {t('vibe_room_desc')}
        </p>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            id="btn-create-room"
            type="button"
            onClick={handleCreateVibeRoom}
            style={{
              flex: 1,
              padding: '12px 14px',
              borderRadius: 'var(--radius-full)',
              background: 'var(--color-canvas)',
              border: '1px solid var(--color-card-border)',
              color: 'var(--color-ink)',
              fontSize: '0.8125rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <Sparkles size={14} color="var(--color-accent)" />
            {t('create_room_btn')}
          </button>

          <button
            id="btn-toggle-join"
            type="button"
            onClick={() => setShowRoomModal(!showRoomModal)}
            style={{
              padding: '12px 16px',
              borderRadius: 'var(--radius-full)',
              background: showRoomModal ? 'var(--color-accent-glow)' : 'var(--color-canvas)',
              border: '1px solid var(--color-card-border)',
              color: 'var(--color-ink)',
              fontSize: '0.8125rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {t('join_room_btn')}
          </button>
        </div>

        {/* Join Code Input Form */}
        {showRoomModal && (
          <motion.form
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            onSubmit={handleJoinVibeRoom}
            style={{ display: 'flex', gap: '8px', marginTop: '4px' }}
          >
            <input
              id="input-room-code"
              type="text"
              maxLength={6}
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              placeholder={t('room_code_placeholder')}
              style={{
                flex: 1,
                padding: '10px 14px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-card-border)',
                background: 'var(--color-canvas)',
                fontSize: '0.875rem',
                fontWeight: 700,
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                color: 'var(--color-ink)',
                outline: 'none',
              }}
            />
            <button
              id="btn-submit-join"
              type="submit"
              disabled={!roomCode.trim()}
              style={{
                padding: '10px 18px',
                borderRadius: 'var(--radius-md)',
                background: roomCode.trim() ? 'var(--color-ink)' : 'var(--color-ink-subtle)',
                color: '#ffffff',
                fontSize: '0.8125rem',
                fontWeight: 700,
                border: 'none',
                cursor: roomCode.trim() ? 'pointer' : 'not-allowed',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              {t('join_room_btn')}
              <ArrowRight size={14} />
            </button>
          </motion.form>
        )}
      </div>
    </div>
  );
}
