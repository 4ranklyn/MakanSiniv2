import { useState } from 'react';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { Compass, Users, Sparkles, Navigation, DollarSign, ArrowRight } from 'lucide-react';
import ToggleChipGroup from './ui/ToggleChipGroup';
import DisclosureButton from './ui/DisclosureButton';
import StatusAlert from './ui/StatusAlert';

const DEFAULT_DRAFT = {
  craving: '',
  maxDistance: 5.0,
  priceLevels: [1, 2],
  roomCode: '',
  showRoomModal: false,
  joinError: null,
};

export default function SurveyView({
  draft,
  onDraftChange,
  onSurveyComplete,
  onCreateRoom,
  onJoinRoom,
}) {
  const { t } = useTranslation();
  const [localDraft, setLocalDraft] = useState(DEFAULT_DRAFT);

  const activeDraft = draft ?? localDraft;
  const updateDraft = (patchOrUpdater) => {
    if (onDraftChange) {
      onDraftChange(patchOrUpdater);
    } else {
      setLocalDraft((prev) =>
        typeof patchOrUpdater === 'function'
          ? patchOrUpdater(prev)
          : { ...prev, ...patchOrUpdater }
      );
    }
  };

  const { craving, maxDistance, priceLevels, roomCode, showRoomModal, joinError } = activeDraft;

  const quickMoods = [
    { key: 'warm', label: t('mood_warm'), value: 'makanan berkuah hangat soto sup bakso' },
    { key: 'spicy', label: t('mood_spicy'), value: 'makanan pedas ayam geprek sambal' },
    { key: 'coffee', label: t('mood_coffee'), value: 'kopi susu cafe nongkrong santai' },
    { key: 'budget', label: t('mood_budget'), value: 'makanan murah hemat angkringan warung' },
    { key: 'sweet', label: t('mood_sweet'), value: 'dessert manis roti martabak es' },
  ];

  const distanceOptions = [
    { key: 'walk', label: t('walk'), value: 1.5 },
    { key: 'ride', label: t('ride'), value: 5.0 },
    { key: 'explore', label: t('explore'), value: 15.0 },
  ];

  const priceOptions = [
    { key: 'low', label: t('budget_low'), value: 1 },
    { key: 'med', label: t('budget_med'), value: 2 },
    { key: 'high', label: t('budget_high'), value: 3 },
  ];

  const handleTogglePrice = (val) => {
    updateDraft((prev) => {
      const current = prev.priceLevels || [1, 2];
      if (current.includes(val)) {
        if (current.length === 1) return prev; // keep at least one
        return { ...prev, priceLevels: current.filter((p) => p !== val) };
      }
      return { ...prev, priceLevels: [...current, val].sort() };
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
    if (!roomCode.trim()) {
      updateDraft({ joinError: t('join_room_error_empty') });
      return;
    }
    updateDraft({ joinError: null });
    onJoinRoom(roomCode.trim().toUpperCase());
  };

  return (
    <div style={{ padding: '16px 20px 28px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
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
          <label htmlFor="craving-input" className="sr-only">
            {t('craving_title')}
          </label>
          <textarea
            id="craving-input"
            value={craving}
            onChange={(e) => updateDraft({ craving: e.target.value })}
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
              fontFamily: 'var(--font-body)',
              boxSizing: 'border-box',
            }}
          />
        </div>

        {/* Quick Mood Chips */}
        <div style={{ marginTop: '12px' }}>
          <div
            id="quick-moods-label"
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
          <ToggleChipGroup
            labelId="quick-moods-label"
            options={quickMoods}
            isSelected={(mood) => craving === mood.value}
            onSelect={(mood) => updateDraft({ craving: craving === mood.value ? '' : mood.value })}
            containerStyle={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}
            getChipStyle={(selected) => ({
              background: selected ? 'var(--color-accent-glow)' : 'var(--color-canvas)',
              border: selected ? '1.5px solid var(--color-accent)' : '1px solid var(--color-card-border)',
              color: selected ? 'var(--color-accent)' : 'var(--color-ink)',
              padding: '6px 12px',
              borderRadius: 'var(--radius-full)',
              fontSize: '0.8125rem',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.2s ease',
              whiteSpace: 'nowrap',
            })}
          />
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
            id="distance-group-label"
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
            <Navigation size={14} color="var(--color-accent)" aria-hidden="true" />
            {t('distance_title')}
          </div>
          <ToggleChipGroup
            labelId="distance-group-label"
            options={distanceOptions}
            isSelected={(opt) => maxDistance === opt.value}
            onSelect={(opt) => updateDraft({ maxDistance: opt.value })}
            containerStyle={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}
            getChipStyle={(selected) => ({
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
            })}
          />
        </div>

        {/* Budget Selector */}
        <div>
          <div
            id="budget-group-label"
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
            <DollarSign size={14} color="var(--color-accent)" aria-hidden="true" />
            {t('budget_title')}
          </div>
          <ToggleChipGroup
            labelId="budget-group-label"
            options={priceOptions}
            isSelected={(opt) => priceLevels.includes(opt.value)}
            onSelect={(opt) => handleTogglePrice(opt.value)}
            containerStyle={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}
            getChipStyle={(selected) => ({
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
            })}
          />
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
          boxShadow: '0 8px 24px rgba(196, 55, 0, 0.3)',
          letterSpacing: '-0.01em',
        }}
      >
        <Compass size={20} aria-hidden="true" />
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
          <Users size={18} color="var(--color-accent)" aria-hidden="true" />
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
            <Sparkles size={14} color="var(--color-accent)" aria-hidden="true" />
            {t('create_room_btn')}
          </button>

          <DisclosureButton
            id="btn-toggle-join"
            expanded={showRoomModal}
            controlsId="join-room-panel"
            onClick={() => updateDraft({ showRoomModal: !showRoomModal })}
            style={{
              padding: '12px 16px',
              borderRadius: 'var(--radius-full)',
              background: showRoomModal ? 'var(--color-accent-glow)' : 'var(--color-canvas)',
              border: showRoomModal ? '1.5px solid var(--color-accent)' : '1px solid var(--color-card-border)',
              color: showRoomModal ? 'var(--color-accent)' : 'var(--color-ink)',
              fontSize: '0.8125rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {t('join_room_btn')}
          </DisclosureButton>
        </div>

        {/* Join Code Input Form */}
        {showRoomModal && (
          <motion.form
            id="join-room-panel"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            onSubmit={handleJoinVibeRoom}
            style={{ display: 'flex', gap: '8px', marginTop: '4px' }}
          >
            <label htmlFor="input-room-code" className="sr-only">
              {t('room_code_placeholder')}
            </label>
            <input
              id="input-room-code"
              type="text"
              maxLength={6}
              value={roomCode}
              onChange={(e) =>
                updateDraft({ roomCode: e.target.value.toUpperCase(), joinError: null })
              }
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
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          </motion.form>
        )}

        {/* Persistent alert container for join room errors */}
        <StatusAlert
          id="survey-join-error"
          role="alert"
          message={joinError}
          style={{
            fontSize: '0.8125rem',
            color: 'var(--color-reject)',
            fontWeight: 600,
            marginTop: '2px',
          }}
        />
      </div>
    </div>
  );
}
