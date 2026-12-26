import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useTranslation } from 'react-i18next';
import {
  MessageSquare,
  Send,
  MapPin,
  Clock,
  User,
  Compass,
  Sparkles,
  TrendingUp,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { API_BASE_URL as API_URL } from '../config/api';
import { authFetch } from '../utils/session';
import DisclosureButton from './ui/DisclosureButton';
import StatusAlert from './ui/StatusAlert';

const PAGE_SIZE = 20;

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.1 },
  },
};

const cardVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { type: 'spring', stiffness: 260, damping: 25 },
  },
};

function getReplyCount(post, commentsMap) {
  if (Array.isArray(commentsMap[post.id])) {
    return commentsMap[post.id].length;
  }
  return post.reply_count ?? post.comment_count ?? post.commentCount ?? post.comments?.length ?? 0;
}

function mergeUniquePosts(existing, incoming) {
  const seen = new Set(existing.map((p) => p.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

export default function CommunityView({ likedRestaurants = [] }) {
  const { t, i18n } = useTranslation();

  // Timeline & Pagination State
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [timelineError, setTimelineError] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(null);
  const [nextOffset, setNextOffset] = useState(0);

  // Trends State (language-dependent)
  const [trendsData, setTrendsData] = useState(null);
  const [trendsLoading, setTrendsLoading] = useState(true);
  const [trendsError, setTrendsError] = useState(false);

  // Post Form State
  const [reviewText, setReviewText] = useState('');
  const [userName, setUserName] = useState(() => localStorage.getItem('makansini_handle') || '');
  const [selectedRestId, setSelectedRestId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);

  // Active Comment Post ID
  const [activePostId, setActivePostId] = useState(null);

  // Per-post isolated comment state maps keyed by post.id
  const [commentsMap, setCommentsMap] = useState({});
  const [commentsLoading, setCommentsLoading] = useState({});
  const [commentsError, setCommentsError] = useState({});
  const [replyDrafts, setReplyDrafts] = useState({});
  const [commentErrors, setCommentErrors] = useState({});
  const [commentUserName, setCommentUserName] = useState(
    () => localStorage.getItem('makansini_handle') || ''
  );
  const [submittingComments, setSubmittingComments] = useState({});

  // Fetch a page of community posts (language-independent)
  const fetchTimelinePage = useCallback(
    async ({ offset = 0, append = false, signal } = {}) => {
      if (append) {
        setLoadingMore(true);
        setLoadMoreError(null);
      } else {
        setLoading(true);
        setTimelineError(null);
      }

      try {
        const res = await fetch(
          `${API_URL}/api/community/posts?limit=${PAGE_SIZE}&offset=${offset}`,
          { signal }
        );
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const payload = await res.json();

        let incoming = [];
        let moreAvailable = false;

        if (Array.isArray(payload)) {
          incoming = payload;
          const hasMoreHeader = res.headers?.get?.('X-Has-More');
          if (hasMoreHeader !== null && hasMoreHeader !== undefined) {
            moreAvailable = hasMoreHeader.toLowerCase() === 'true';
          } else {
            moreAvailable = incoming.length >= PAGE_SIZE;
          }
        } else if (payload && Array.isArray(payload.posts)) {
          incoming = payload.posts;
          moreAvailable = Boolean(payload.has_more ?? payload.hasMore);
        }

        if (append) {
          setPosts((prev) => {
            const merged = mergeUniquePosts(prev, incoming);
            if (merged.length === prev.length) {
              moreAvailable = false;
            }
            return merged;
          });
          setNextOffset(offset + incoming.length);
          setHasMore(moreAvailable && incoming.length > 0);
        } else {
          setPosts(incoming);
          setNextOffset(incoming.length);
          setHasMore(moreAvailable);
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
        console.error('Community timeline fetch error:', err);
        if (append) {
          setLoadMoreError('load_more_error');
        } else {
          setTimelineError('timeline_error');
        }
      } finally {
        if (!signal?.aborted) {
          if (append) {
            setLoadingMore(false);
          } else {
            setLoading(false);
          }
        }
      }
    },
    []
  );

  // Fetch AI trends (language-dependent)
  const fetchTrends = useCallback(async ({ lang, signal } = {}) => {
    setTrendsLoading(true);
    setTrendsError(false);
    try {
      const res = await fetch(`${API_URL}/api/community/trends?lang=${encodeURIComponent(lang)}`, {
        headers: { 'Accept-Language': lang },
        signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setTrendsData(data);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      console.error('Community trends fetch error:', err);
      setTrendsError(true);
    } finally {
      if (!signal?.aborted) {
        setTrendsLoading(false);
      }
    }
  }, []);

  // Effect 1: Load posts ONCE on mount (never refetched when i18n.language toggles)
  useEffect(() => {
    const controller = new AbortController();
    const run = async () => {
      await fetchTimelinePage({ offset: 0, append: false, signal: controller.signal });
    };
    run();
    return () => controller.abort();
  }, [fetchTimelinePage]);

  // Effect 2: Load/refresh AI trends when language changes
  useEffect(() => {
    const controller = new AbortController();
    const run = async () => {
      await fetchTrends({ lang: i18n.language, signal: controller.signal });
    };
    run();
    return () => controller.abort();
  }, [i18n.language, fetchTrends]);

  // Fetch comments for a specific post
  const fetchComments = async (postId) => {
    setCommentsLoading((prev) => ({ ...prev, [postId]: true }));
    setCommentsError((prev) => ({ ...prev, [postId]: null }));
    try {
      const res = await fetch(`${API_URL}/api/community/posts/${postId}/comments`, {
        headers: { 'Accept-Language': i18n.language },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const list = Array.isArray(data) ? data : [];
      setCommentsMap((prev) => ({ ...prev, [postId]: list }));
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, commentCount: list.length, reply_count: list.length } : p))
      );
    } catch (err) {
      console.error('Comments fetch error:', err);
      setCommentsError((prev) => ({ ...prev, [postId]: t('comments_load_error') }));
    } finally {
      setCommentsLoading((prev) => ({ ...prev, [postId]: false }));
    }
  };

  const handleToggleDiscussion = (postId) => {
    if (activePostId === postId) {
      setActivePostId(null);
    } else {
      setActivePostId(postId);
      fetchComments(postId);
    }
  };

  // Submit new review post
  const handlePublishPost = async (e) => {
    e.preventDefault();
    setFormError(null);

    const txt = reviewText.trim();
    const handle = userName.trim();
    if (!txt || !handle) {
      setFormError(t('form_error_required'));
      return;
    }

    setIsSubmitting(true);
    let restaurantName = '';
    const selectedRest = likedRestaurants.find((r) => r.id === selectedRestId);
    if (selectedRest) {
      restaurantName = selectedRest.name;
    }

    try {
      const res = await authFetch(`${API_URL}/api/community/posts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept-Language': i18n.language,
        },
        body: JSON.stringify({
          user_name: handle.startsWith('@') ? handle : `@${handle}`,
          review_text: txt,
          restaurant_id: selectedRestId || undefined,
          restaurant_name: restaurantName || undefined,
        }),
      });

      if (!res.ok) throw new Error(t('post_submit_error'));
      const newPost = await res.json();

      localStorage.setItem('makansini_handle', handle);
      setCommentUserName(handle);

      setPosts((prev) => [newPost, ...prev]);
      setNextOffset((prev) => prev + 1);
      setReviewText('');
      setSelectedRestId('');
    } catch (err) {
      setFormError(err.message || t('post_submit_error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Submit comment for a specific post (isolated draft & error by postId)
  const handlePublishComment = async (e, postId) => {
    e.preventDefault();
    setCommentErrors((prev) => ({ ...prev, [postId]: null }));

    const txt = (replyDrafts[postId] || '').trim();
    const handle = commentUserName.trim();
    if (!txt || !handle) {
      setCommentErrors((prev) => ({ ...prev, [postId]: t('comment_error_required') }));
      return;
    }

    setSubmittingComments((prev) => ({ ...prev, [postId]: true }));
    try {
      const res = await authFetch(`${API_URL}/api/community/posts/${postId}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept-Language': i18n.language,
        },
        body: JSON.stringify({
          user_name: handle.startsWith('@') ? handle : `@${handle}`,
          comment_text: txt,
        }),
      });

      if (!res.ok) throw new Error(t('comment_submit_error'));
      const newComment = await res.json();

      localStorage.setItem('makansini_handle', handle);
      setUserName(handle);

      setCommentsMap((prev) => {
        const updated = [...(prev[postId] || []), newComment];
        return { ...prev, [postId]: updated };
      });
      setPosts((prev) =>
        prev.map((p) => {
          if (p.id !== postId) return p;
          const nextCount = getReplyCount(p, commentsMap) + 1;
          return { ...p, commentCount: nextCount, reply_count: nextCount };
        })
      );
      setReplyDrafts((prev) => ({ ...prev, [postId]: '' }));
    } catch (err) {
      setCommentErrors((prev) => ({
        ...prev,
        [postId]: err.message || t('comment_submit_error'),
      }));
    } finally {
      setSubmittingComments((prev) => ({ ...prev, [postId]: false }));
    }
  };

  const formatTime = (timeStr) => {
    try {
      const d = new Date(timeStr);
      const diffMs = new Date() - d;
      const diffMins = Math.floor(diffMs / 60000);
      if (diffMins < 1) return t('just_now');
      if (diffMins < 60) return t('minutes_ago', { count: diffMins });
      const diffHours = Math.floor(diffMins / 60);
      if (diffHours < 24) return t('hours_ago', { count: diffHours });
      return d.toLocaleDateString(i18n.language === 'id' ? 'id-ID' : 'en-US', {
        day: 'numeric',
        month: 'short',
      });
    } catch {
      return '';
    }
  };

  return (
    <motion.div
      variants={containerVariants}
      initial="hidden"
      animate="visible"
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
        padding: '8px 20px 32px',
      }}
    >
      {/* ── Heading ── */}
      <div style={{ textAlign: 'center' }}>
        <span className="text-caption" style={{ color: 'var(--color-accent)', fontWeight: 700, fontSize: '0.75rem' }}>
          {t('taste_timeline')}
        </span>
        <h2 className="text-headline" style={{ marginTop: '4px', color: 'var(--color-ink)', fontSize: '1.5rem', fontWeight: 800 }}>
          {t('community_feed')}
        </h2>
        <p style={{ fontSize: '0.8125rem', color: 'var(--color-ink-muted)', marginTop: '2px' }}>
          {t('community_desc')}
        </p>
      </div>

      {/* ── AI Insights: Tren Kuliner Lokal ── */}
      <motion.div
        variants={cardVariants}
        style={{
          position: 'relative',
          borderRadius: 'var(--radius-lg, 16px)',
          padding: '2px',
          background:
            'linear-gradient(135deg, rgba(255,175,64,0.5), rgba(255,107,107,0.4), rgba(168,85,247,0.5), rgba(59,130,246,0.4))',
          backgroundSize: '300% 300%',
          animation: 'shimmer-gradient 6s ease-in-out infinite',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            background: 'var(--color-glass, rgba(255,255,255,0.92))',
            backdropFilter: 'blur(20px)',
            WebkitBackdropFilter: 'blur(20px)',
            borderRadius: 'calc(var(--radius-lg, 16px) - 2px)',
            padding: '18px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          {/* Widget Header */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div
              aria-hidden="true"
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '8px',
                background: 'linear-gradient(135deg, #C43700, #B91C1C, #6D28D9)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Sparkles size={14} color="#fff" />
            </div>
            <div>
              <span
                style={{
                  fontSize: '0.8125rem',
                  fontWeight: 800,
                  color: 'var(--color-ink)',
                  letterSpacing: '-0.01em',
                }}
              >
                {t('ai_insights')}
              </span>
              <span
                style={{
                  fontSize: '0.6875rem',
                  fontWeight: 600,
                  color: 'var(--color-ink-muted)',
                  marginLeft: '6px',
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                }}
              >
                {t('local_trends')}
              </span>
            </div>
          </div>

          {/* Content */}
          {trendsLoading ? (
            <StatusAlert role="status">
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <span className="sr-only">{t('loading_trends')}</span>
                <div
                  style={{
                    height: '12px',
                    borderRadius: '6px',
                    background: 'linear-gradient(90deg, rgba(0,0,0,0.04) 25%, rgba(0,0,0,0.08) 50%, rgba(0,0,0,0.04) 75%)',
                    backgroundSize: '200% 100%',
                    animation: 'shimmer-skeleton 1.5s ease-in-out infinite',
                    width: '100%',
                  }}
                />
                <div
                  style={{
                    height: '12px',
                    borderRadius: '6px',
                    background: 'linear-gradient(90deg, rgba(0,0,0,0.04) 25%, rgba(0,0,0,0.08) 50%, rgba(0,0,0,0.04) 75%)',
                    backgroundSize: '200% 100%',
                    animation: 'shimmer-skeleton 1.5s ease-in-out infinite',
                    width: '75%',
                  }}
                />
              </div>
            </StatusAlert>
          ) : trendsError || !trendsData ? (
            <StatusAlert
              id="trends-error-alert"
              role="alert"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <AlertCircle size={15} color="var(--color-reject)" aria-hidden="true" style={{ flexShrink: 0 }} />
                <p style={{ fontSize: '0.8125rem', color: 'var(--color-reject)', fontWeight: 600, margin: 0 }}>
                  {t('trends_error')}
                </p>
              </div>
              <button
                id="btn-retry-trends"
                type="button"
                onClick={() => fetchTrends({ lang: i18n.language })}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-full)',
                  border: '1px solid var(--color-accent)',
                  background: '#ffffff',
                  color: 'var(--color-accent)',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <RefreshCw size={12} aria-hidden="true" />
                {t('retry_btn')}
              </button>
            </StatusAlert>
          ) : (
            <>
              <p
                style={{
                  fontSize: '0.8125rem',
                  color: 'var(--color-ink)',
                  lineHeight: 1.5,
                  margin: 0,
                  fontWeight: 500,
                }}
              >
                {trendsData.summary}
              </p>

              {/* Tag Pills (AA contrast colors) */}
              {trendsData.tags && trendsData.tags.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '2px' }}>
                  {trendsData.tags.map((tag, idx) => (
                    <motion.span
                      key={tag + idx}
                      initial={{ opacity: 0, scale: 0.8 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ delay: idx * 0.1, type: 'spring', stiffness: 300, damping: 20 }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '4px 10px',
                        borderRadius: '20px',
                        fontSize: '0.6875rem',
                        fontWeight: 700,
                        letterSpacing: '0.02em',
                        background: [
                          'rgba(180, 83, 9, 0.1)',
                          'rgba(109, 40, 217, 0.1)',
                          'rgba(4, 120, 87, 0.1)',
                          'rgba(190, 24, 93, 0.1)',
                          'rgba(185, 28, 28, 0.1)',
                        ][idx % 5],
                        color: ['#92400E', '#5B21B6', '#065F46', '#9D174D', '#991B1B'][idx % 5],
                        border:
                          '1px solid ' +
                          [
                            'rgba(180, 83, 9, 0.25)',
                            'rgba(109, 40, 217, 0.25)',
                            'rgba(4, 120, 87, 0.25)',
                            'rgba(190, 24, 93, 0.25)',
                            'rgba(185, 28, 28, 0.25)',
                          ][idx % 5],
                      }}
                    >
                      <TrendingUp size={10} aria-hidden="true" />
                      {tag.startsWith('#') ? tag : `#${tag}`}
                    </motion.span>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </motion.div>

      <style>{`
        @keyframes shimmer-gradient {
          0% { background-position: 0% 50%; }
          50% { background-position: 100% 50%; }
          100% { background-position: 0% 50%; }
        }
        @keyframes shimmer-skeleton {
          0% { background-position: -200% 0; }
          100% { background-position: 200% 0; }
        }
      `}</style>

      {/* ── Share Review Form ── */}
      <motion.div
        variants={cardVariants}
        className="card-surface glass-card"
        style={{
          padding: '20px',
          background: 'var(--color-card-bg)',
          borderRadius: 'var(--radius-lg)',
          border: '1px solid var(--color-card-border)',
          boxShadow: 'var(--shadow-card)',
        }}
      >
        <form onSubmit={handlePublishPost} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div>
            <label
              htmlFor="community-review-text"
              style={{ fontSize: '0.8125rem', fontWeight: 700, color: 'var(--color-ink)' }}
            >
              {t('write_review')}
            </label>
          </div>

          <textarea
            id="community-review-text"
            value={reviewText}
            onChange={(e) => setReviewText(e.target.value)}
            placeholder={t('review_placeholder')}
            required
            style={{
              width: '100%',
              minHeight: '80px',
              padding: '12px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-card-border)',
              background: 'var(--color-canvas)',
              color: 'var(--color-ink)',
              fontFamily: 'var(--font-body)',
              fontSize: '0.875rem',
              resize: 'none',
              boxSizing: 'border-box',
            }}
          />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            {/* Handle Name */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
              <label
                htmlFor="community-user-handle"
                style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-ink-muted)' }}
              >
                {t('pseudonym')}
              </label>
              <input
                id="community-user-handle"
                type="text"
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                placeholder={t('handle_placeholder')}
                required
                maxLength={20}
                style={{
                  width: '100%',
                  minWidth: 0,
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--color-card-border)',
                  background: 'var(--color-canvas)',
                  color: 'var(--color-ink)',
                  fontSize: '0.8125rem',
                }}
              />
            </div>

            {/* Tag Restaurant Dropdown */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
              <label
                htmlFor="community-restaurant-select"
                style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--color-ink-muted)' }}
              >
                {t('tag_location')}
              </label>
              <select
                id="community-restaurant-select"
                value={selectedRestId}
                onChange={(e) => setSelectedRestId(e.target.value)}
                style={{
                  width: '100%',
                  minWidth: 0,
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--color-card-border)',
                  background: 'var(--color-canvas)',
                  color: 'var(--color-ink)',
                  fontSize: '0.8125rem',
                  height: '38px',
                }}
              >
                <option value="">{t('select_place')}</option>
                {likedRestaurants.map((rest) => (
                  <option key={rest.id} value={rest.id}>
                    {rest.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <StatusAlert
            id="community-form-error"
            role="alert"
            message={formError}
            style={{ fontSize: '0.75rem', color: 'var(--color-reject)', fontWeight: 600 }}
          />

          <motion.button
            type="submit"
            className="btn-primary"
            disabled={isSubmitting || reviewText.trim() === '' || userName.trim() === ''}
            whileTap={{ scale: 0.98 }}
            style={{
              padding: '12px 18px',
              fontSize: '0.875rem',
              borderRadius: 'var(--radius-md)',
              alignSelf: 'flex-end',
              background: 'var(--color-accent)',
              color: '#ffffff',
              border: 'none',
              fontWeight: 700,
              cursor: isSubmitting || reviewText.trim() === '' || userName.trim() === '' ? 'not-allowed' : 'pointer',
              opacity: isSubmitting || reviewText.trim() === '' || userName.trim() === '' ? 0.65 : 1,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Send size={14} aria-hidden="true" />
            {t('share_post')}
          </motion.button>
        </form>
      </motion.div>

      {/* ── Feed Section ── */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={{ paddingLeft: '4px' }}>
          <h3 style={{ fontSize: '0.9375rem', fontWeight: 800, color: 'var(--color-ink)', margin: 0 }}>
            {t('recent_timeline')}
          </h3>
        </div>

        {loading ? (
          <StatusAlert
            role="status"
            style={{ textAlign: 'center', padding: '40px 0' }}
          >
            <span style={{ fontSize: '0.875rem', color: 'var(--color-ink-muted)' }}>
              {t('loading_feed')}
            </span>
          </StatusAlert>
        ) : timelineError ? (
          <StatusAlert
            id="timeline-error-alert"
            role="alert"
            style={{
              background: 'var(--color-card-bg)',
              border: '1px solid rgba(200, 30, 30, 0.3)',
              borderRadius: 'var(--radius-lg)',
              padding: '28px 20px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <AlertCircle size={28} color="var(--color-reject)" aria-hidden="true" />
            <p style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--color-reject)', margin: 0 }}>
              {t(timelineError)}
            </p>
            <button
              id="btn-retry-timeline"
              type="button"
              onClick={() => fetchTimelinePage({ offset: 0, append: false })}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '10px 18px',
                borderRadius: 'var(--radius-full)',
                background: 'var(--color-accent)',
                color: '#ffffff',
                border: 'none',
                fontSize: '0.8125rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={14} aria-hidden="true" />
              {t('retry_btn')}
            </button>
          </StatusAlert>
        ) : posts.length === 0 ? (
          <div
            className="card-surface"
            style={{
              padding: '40px 20px',
              textAlign: 'center',
              background: 'var(--color-card-bg)',
              borderRadius: 'var(--radius-lg)',
              border: '1px solid var(--color-card-border)',
            }}
          >
            <Compass size={32} aria-hidden="true" style={{ color: 'var(--color-ink-subtle)', margin: '0 auto 10px' }} />
            <p style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--color-ink-muted)' }}>
              {t('no_feed_posts')}
            </p>
            <p style={{ fontSize: '0.75rem', color: 'var(--color-ink-subtle)', marginTop: '4px' }}>
              {t('no_feed_posts_desc')}
            </p>
          </div>
        ) : (
          <>
            {posts.map((post) => {
              const isDiscussionOpen = activePostId === post.id;
              const comments = commentsMap[post.id] || [];
              const replyCount = getReplyCount(post, commentsMap);
              const postDraft = replyDrafts[post.id] || '';
              const postCommentError = commentErrors[post.id] || null;
              const postLoadError = commentsError[post.id] || null;
              const isPostSubmitting = Boolean(submittingComments[post.id]);
              const panelId = `discussion-panel-${post.id}`;

              return (
                <motion.article
                  key={post.id}
                  variants={cardVariants}
                  className="card-surface"
                  style={{
                    background: 'var(--color-card-bg)',
                    border: '1px solid var(--color-card-border)',
                    borderRadius: 'var(--radius-lg)',
                    padding: '16px 18px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                    boxShadow: 'var(--shadow-card)',
                  }}
                >
                  {/* Post Header */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <div
                        aria-hidden="true"
                        style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '50%',
                          background: 'var(--color-accent-glow)',
                          color: 'var(--color-accent)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 'bold',
                          fontSize: '0.875rem',
                        }}
                      >
                        <User size={16} />
                      </div>
                      <div>
                        <p style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--color-ink)' }}>
                          {post.userName}
                        </p>
                        <p
                          style={{
                            fontSize: '0.6875rem',
                            color: 'var(--color-ink-muted)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          <Clock size={10} aria-hidden="true" />
                          {formatTime(post.createdAt)}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Post Content */}
                  <div style={{ fontSize: '0.875rem', color: 'var(--color-ink)', lineHeight: 1.5 }}>
                    {post.reviewText}
                  </div>

                  {/* Tagged Restaurant */}
                  {post.restaurantName && (
                    <div style={{ alignSelf: 'flex-start' }}>
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(post.restaurantName)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="chip-toggle"
                        style={{
                          padding: '6px 12px',
                          fontSize: '0.75rem',
                          borderRadius: 'var(--radius-full)',
                          border: '1px solid var(--color-accent)',
                          background: 'var(--color-canvas)',
                          color: 'var(--color-accent)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                          textDecoration: 'none',
                          fontWeight: 600,
                        }}
                      >
                        <MapPin size={12} aria-hidden="true" />
                        <span>
                          {t('tagged_place_prefix')} <strong>{post.restaurantName}</strong>
                        </span>
                      </a>
                    </div>
                  )}

                  <div style={{ height: '1px', background: 'var(--color-card-border)', margin: '4px 0' }} />

                  {/* Card Actions */}
                  <div style={{ display: 'flex', gap: '16px' }}>
                    <DisclosureButton
                      id={`btn-discussion-${post.id}`}
                      expanded={isDiscussionOpen}
                      controlsId={panelId}
                      onClick={() => handleToggleDiscussion(post.id)}
                      style={{
                        border: 'none',
                        color: isDiscussionOpen ? 'var(--color-accent)' : 'var(--color-ink-muted)',
                        fontSize: '0.8125rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '4px 8px',
                        borderRadius: 'var(--radius-sm)',
                        background: isDiscussionOpen ? 'var(--color-accent-glow)' : 'transparent',
                        transition: 'all 0.2s',
                      }}
                    >
                      <MessageSquare size={14} aria-hidden="true" />
                      <span>{t('discussion', { count: replyCount })}</span>
                    </DisclosureButton>
                  </div>

                  {/* Discussion Comment Box */}
                  <AnimatePresence>
                    {isDiscussionOpen && (
                      <motion.div
                        id={panelId}
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.3 }}
                        style={{ overflow: 'hidden' }}
                      >
                        <div
                          style={{
                            background: 'var(--color-canvas)',
                            borderRadius: 'var(--radius-md)',
                            padding: '12px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '12px',
                            marginTop: '8px',
                            border: '1px solid var(--color-card-border)',
                          }}
                        >
                          {/* List Comments */}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-ink-muted)' }}>
                              {t('discussion_room')}
                            </span>

                            {commentsLoading[post.id] && comments.length === 0 ? (
                              <StatusAlert role="status" style={{ textAlign: 'center' }}>
                                <p style={{ fontSize: '0.75rem', color: 'var(--color-ink-muted)', margin: 0 }}>
                                  {t('loading_comments')}
                                </p>
                              </StatusAlert>
                            ) : postLoadError ? (
                              <StatusAlert
                                role="alert"
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '8px',
                                  padding: '8px 10px',
                                  borderRadius: 'var(--radius-sm)',
                                  background: 'rgba(200, 30, 30, 0.08)',
                                }}
                              >
                                <span style={{ fontSize: '0.75rem', color: 'var(--color-reject)', fontWeight: 600 }}>
                                  {postLoadError}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => fetchComments(post.id)}
                                  style={{
                                    padding: '4px 10px',
                                    borderRadius: 'var(--radius-full)',
                                    border: '1px solid var(--color-accent)',
                                    background: '#ffffff',
                                    color: 'var(--color-accent)',
                                    fontSize: '0.7rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                  }}
                                >
                                  {t('retry_btn')}
                                </button>
                              </StatusAlert>
                            ) : comments.length === 0 ? (
                              <p
                                style={{
                                  fontSize: '0.75rem',
                                  color: 'var(--color-ink-muted)',
                                  textAlign: 'center',
                                  padding: '8px 0',
                                }}
                              >
                                {t('no_comments')}
                              </p>
                            ) : (
                              comments.map((comm) => (
                                <div
                                  key={comm.id}
                                  style={{
                                    background: 'var(--color-card-bg)',
                                    borderRadius: 'var(--radius-sm)',
                                    padding: '8px 12px',
                                    border: '1px solid var(--color-card-border)',
                                  }}
                                >
                                  <div
                                    style={{
                                      display: 'flex',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                      marginBottom: '2px',
                                    }}
                                  >
                                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-ink)' }}>
                                      {comm.userName}
                                    </span>
                                    <span style={{ fontSize: '0.6875rem', color: 'var(--color-ink-subtle)' }}>
                                      {formatTime(comm.createdAt)}
                                    </span>
                                  </div>
                                  <p style={{ fontSize: '0.75rem', color: 'var(--color-ink)', lineHeight: 1.4 }}>
                                    {comm.commentText}
                                  </p>
                                </div>
                              ))
                            )}
                          </div>

                          {/* Comment Input (isolated per post.id) */}
                          <form
                            onSubmit={(e) => handlePublishComment(e, post.id)}
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '8px',
                              borderTop: '1px solid var(--color-card-border)',
                              paddingTop: '10px',
                            }}
                          >
                            <label htmlFor={`comment-text-${post.id}`} className="sr-only">
                              {t('comment_placeholder')}
                            </label>
                            <textarea
                              id={`comment-text-${post.id}`}
                              value={postDraft}
                              onChange={(e) =>
                                setReplyDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))
                              }
                              placeholder={t('comment_placeholder')}
                              required
                              style={{
                                width: '100%',
                                minHeight: '50px',
                                padding: '8px',
                                borderRadius: 'var(--radius-sm)',
                                border: '1px solid var(--color-card-border)',
                                background: '#fff',
                                color: 'var(--color-ink)',
                                fontFamily: 'var(--font-body)',
                                fontSize: '0.75rem',
                                resize: 'none',
                                boxSizing: 'border-box',
                              }}
                            />
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: '10px',
                              }}
                            >
                              <label htmlFor={`comment-handle-${post.id}`} className="sr-only">
                                {t('comment_pseudonym')}
                              </label>
                              <input
                                id={`comment-handle-${post.id}`}
                                type="text"
                                value={commentUserName}
                                onChange={(e) => setCommentUserName(e.target.value)}
                                placeholder={t('comment_pseudonym')}
                                required
                                maxLength={20}
                                style={{
                                  flex: 1,
                                  padding: '6px 10px',
                                  borderRadius: 'var(--radius-sm)',
                                  border: '1px solid var(--color-card-border)',
                                  background: '#fff',
                                  color: 'var(--color-ink)',
                                  fontSize: '0.75rem',
                                }}
                              />
                              <motion.button
                                type="submit"
                                disabled={
                                  isPostSubmitting || postDraft.trim() === '' || commentUserName.trim() === ''
                                }
                                whileTap={{ scale: 0.95 }}
                                style={{
                                  padding: '6px 16px',
                                  border: 'none',
                                  borderRadius: 'var(--radius-sm)',
                                  background: 'var(--color-accent)',
                                  color: '#fff',
                                  fontWeight: 700,
                                  fontSize: '0.75rem',
                                  cursor:
                                    isPostSubmitting || postDraft.trim() === '' || commentUserName.trim() === ''
                                      ? 'not-allowed'
                                      : 'pointer',
                                  opacity:
                                    isPostSubmitting || postDraft.trim() === '' || commentUserName.trim() === ''
                                      ? 0.65
                                      : 1,
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                }}
                              >
                                {t('reply')}
                              </motion.button>
                            </div>

                            <StatusAlert
                              id={`comment-error-${post.id}`}
                              role="alert"
                              message={postCommentError}
                              style={{ fontSize: '0.6875rem', color: 'var(--color-reject)', fontWeight: 600 }}
                            />
                          </form>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.article>
              );
            })}

            {/* Load More Pagination Controls */}
            {loadMoreError && (
              <StatusAlert
                role="alert"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-md)',
                  background: 'rgba(200, 30, 30, 0.08)',
                  border: '1px solid rgba(200, 30, 30, 0.25)',
                }}
              >
                <span style={{ fontSize: '0.8125rem', color: 'var(--color-reject)', fontWeight: 600 }}>
                  {t(loadMoreError)}
                </span>
                <button
                  type="button"
                  onClick={() => fetchTimelinePage({ offset: nextOffset, append: true })}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 'var(--radius-full)',
                    border: '1px solid var(--color-accent)',
                    background: '#ffffff',
                    color: 'var(--color-accent)',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {t('retry_btn')}
                </button>
              </StatusAlert>
            )}

            {hasMore && (
              <button
                id="btn-load-more-posts"
                type="button"
                disabled={loadingMore}
                onClick={() => fetchTimelinePage({ offset: nextOffset, append: true })}
                style={{
                  width: '100%',
                  padding: '12px 18px',
                  borderRadius: 'var(--radius-full)',
                  background: 'var(--color-card-bg)',
                  border: '1.5px solid var(--color-card-border)',
                  color: 'var(--color-ink)',
                  fontSize: '0.875rem',
                  fontWeight: 700,
                  cursor: loadingMore ? 'wait' : 'pointer',
                  boxShadow: 'var(--shadow-card)',
                }}
              >
                {loadingMore ? t('loading_more') : t('load_more')}
              </button>
            )}
          </>
        )}
      </div>
    </motion.div>
  );
}
