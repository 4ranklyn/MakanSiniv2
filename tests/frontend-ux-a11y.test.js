import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'src');

function read(relPath) {
  return fs.readFileSync(path.join(rootDir, relPath), 'utf8');
}

function listJsFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listJsFiles(full));
    } else if (entry.name.endsWith('.js') || entry.name.endsWith('.jsx')) {
      results.push(full);
    }
  }
  return results;
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '').trim();
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((c) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hex1, hex2) {
  const l1 = relativeLuminance(hex1);
  const l2 = relativeLuminance(hex2);
  const [lighter, darker] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (lighter + 0.05) / (darker + 0.05);
}

// =========================================================================
// 1. Performance: No unused GSI script, lazy-loaded views, split effects
// =========================================================================
const indexHtml = read('index.html');
assert.ok(
  !indexHtml.includes('accounts.google.com/gsi/client'),
  'index.html must not load unused Google Sign-In script'
);

const appSrc = read('src/App.jsx');
assert.ok(
  appSrc.includes("lazy(() => import('./components/CommunityView'))"),
  'App.jsx must lazy-load CommunityView'
);
assert.ok(
  appSrc.includes("lazy(() => import('./components/SwipeArena'))"),
  'App.jsx must lazy-load SwipeArena'
);
assert.ok(
  appSrc.includes("lazy(() => import('./components/ResultView'))"),
  'App.jsx must lazy-load ResultView'
);
assert.ok(appSrc.includes('<Suspense'), 'App.jsx must wrap lazy views in Suspense');

// =========================================================================
// 2. UX: No blocking window.alert, no outline:none, no jargon
// =========================================================================
const allSrcFiles = listJsFiles(srcDir);
for (const file of allSrcFiles) {
  const content = fs.readFileSync(file, 'utf8');
  const rel = path.relative(rootDir, file);
  assert.ok(
    !/\b(?:window\.)?alert\s*\(/.test(content),
    `${rel} must not call window.alert()`
  );
  assert.ok(
    !/outline\s*:\s*['"]?none['"]?/.test(content),
    `${rel} must not suppress focus outlines with outline: none`
  );
  assert.ok(
    !content.includes('Sustenance Vector'),
    `${rel} must not contain internal jargon "Sustenance Vector"`
  );
}

// =========================================================================
// 3. Contrast & Focus Rings & Mobile Bottom Clearance in src/index.css
// =========================================================================
const cssSrc = read('src/index.css');
assert.ok(cssSrc.includes(':focus-visible'), 'src/index.css must define :focus-visible styles');
assert.ok(
  cssSrc.includes('env(safe-area-inset-bottom'),
  'src/index.css must account for env(safe-area-inset-bottom)'
);

const tokenRegex = /--color-([\w-]+)\s*:\s*(#[0-9A-Fa-f]{6})/g;
const tokens = {};
for (const match of cssSrc.matchAll(tokenRegex)) {
  tokens[match[1]] = match[2];
}
assert.ok(tokens.canvas && tokens['card-bg'] && tokens.accent && tokens['ink-subtle'], 'Core color tokens must exist');

const canvas = tokens.canvas;
const cardBg = tokens['card-bg'];
for (const name of ['ink', 'ink-muted', 'ink-subtle', 'accent', 'reject', 'accept']) {
  const hex = tokens[name];
  assert.ok(hex, `Token --color-${name} must be defined as hex`);
  const ratioCanvas = contrastRatio(hex, canvas);
  const ratioCard = contrastRatio(hex, cardBg);
  assert.ok(
    ratioCanvas >= 4.5,
    `--color-${name} (${hex}) contrast against canvas (${canvas}) is ${ratioCanvas.toFixed(2)}:1, expected >= 4.5:1`
  );
  assert.ok(
    ratioCard >= 4.5,
    `--color-${name} (${hex}) contrast against card-bg (${cardBg}) is ${ratioCard.toFixed(2)}:1, expected >= 4.5:1`
  );
}
const whiteOnAccent = contrastRatio('#FFFFFF', tokens.accent);
assert.ok(
  whiteOnAccent >= 4.5,
  `White text on --color-accent (${tokens.accent}) is ${whiteOnAccent.toFixed(2)}:1, expected >= 4.5:1`
);

// =========================================================================
// 4. Bilingual i18n Completeness (id & en parity)
// =========================================================================
const i18nMod = await import('../src/config/i18n.js');
const i18n = i18nMod.default;
const idKeys = Object.keys(i18n.getResourceBundle('id', 'translation')).sort();
const enKeys = Object.keys(i18n.getResourceBundle('en', 'translation')).sort();
assert.deepEqual(idKeys, enKeys, 'Indonesian and English translation bundles must have identical keys');
assert.ok(idKeys.length >= 90, 'Translation bundles must include all UI and accessibility keys');

// =========================================================================
// 5. Tab State Preservation & Vibe Room Waiting State
// =========================================================================
assert.ok(appSrc.includes('useVibeRoomPolling'), 'App.jsx must own Vibe Room background polling');
assert.ok(appSrc.includes('surveyDraft'), 'App.jsx must lift SurveyView draft state');
assert.ok(appSrc.includes('arenaIndex') && appSrc.includes('arenaAccepted'), 'App.jsx must lift SwipeArena progress');

const swipeArenaSrc = read('src/components/SwipeArena.jsx');
assert.ok(
  swipeArenaSrc.includes('nextIndex >= locations.length && !roomId'),
  'SwipeArena must NOT route to solo verdict at deck end in Vibe Room mode'
);
assert.ok(
  swipeArenaSrc.includes('id="vibe-room-waiting"') &&
    swipeArenaSrc.includes('id="btn-copy-room-code"') &&
    swipeArenaSrc.includes('id="btn-view-solo-picks"') &&
    swipeArenaSrc.includes('id="btn-leave-room"'),
  'SwipeArena must render Vibe Room waiting view controls'
);
assert.ok(
  swipeArenaSrc.includes('<LiveRegion') && swipeArenaSrc.includes('<ProgressBar'),
  'SwipeArena must use persistent LiveRegion and ProgressBar primitives'
);

const pollingSrc = read('src/hooks/useVibeRoomPolling.js');
assert.ok(
  pollingSrc.includes('/api/rooms/status') && pollingSrc.includes('AbortController'),
  'useVibeRoomPolling must poll /api/rooms/status with AbortController cleanup'
);

// =========================================================================
// 6. CommunityView: Error Recovery, Reply Counts, Draft Isolation, Pagination, Split Effects
// =========================================================================
const communitySrc = read('src/components/CommunityView.jsx');
assert.ok(
  communitySrc.includes('timelineError') &&
    communitySrc.includes('trendsError') &&
    communitySrc.includes('commentsError') &&
    communitySrc.includes('loadMoreError'),
  'CommunityView must track explicit error states for timeline, trends, comments, and pagination'
);
assert.ok(
  communitySrc.includes('btn-retry-timeline') && communitySrc.includes('btn-retry-trends'),
  'CommunityView must render Retry buttons on fetch failures'
);
assert.ok(
  communitySrc.includes('replyDrafts') && communitySrc.includes('commentErrors'),
  'CommunityView must isolate reply drafts and errors per post ID'
);
assert.ok(
  communitySrc.includes('post.reply_count') &&
    communitySrc.includes('post.comment_count') &&
    communitySrc.includes('post.commentCount'),
  'CommunityView must read accurate reply counts before opening threads'
);
assert.ok(
  communitySrc.includes('limit=${PAGE_SIZE}&offset=${offset}') &&
    communitySrc.includes('X-Has-More') &&
    communitySrc.includes('has_more') &&
    communitySrc.includes('btn-load-more-posts'),
  'CommunityView must support Load More pagination for both array and object responses'
);
// Ensure posts effect does not depend on i18n.language
const postsEffectMatch = communitySrc.match(/Effect 1[\s\S]*?useEffect\([\s\S]*?\}, \[(.*?)\]\);/);
assert.ok(postsEffectMatch, 'CommunityView must have dedicated posts mount effect');
assert.ok(
  !postsEffectMatch[1].includes('i18n.language'),
  'CommunityView posts effect must NOT depend on i18n.language'
);

// =========================================================================
// 7. Accessibility: Landmarks, Live Regions, Toggle States, Disclosures, Labels
// =========================================================================
assert.ok(
  appSrc.includes('<nav') &&
    appSrc.includes("aria-current={isActive ? 'page' : undefined}") &&
    appSrc.includes('aria-pressed={i18n.language === \'en\'}'),
  'App.jsx must expose <nav>, aria-current="page", and language toggle aria-pressed'
);

const surveySrc = read('src/components/SurveyView.jsx');
assert.ok(
  surveySrc.includes('htmlFor="craving-input"') &&
    surveySrc.includes('htmlFor="input-room-code"') &&
    surveySrc.includes('<ToggleChipGroup') &&
    surveySrc.includes('<DisclosureButton') &&
    surveySrc.includes('<StatusAlert'),
  'SurveyView must include programmatic labels, ToggleChipGroup, DisclosureButton, and StatusAlert'
);

assert.ok(
  communitySrc.includes('htmlFor="community-review-text"') &&
    communitySrc.includes('htmlFor="community-user-handle"') &&
    communitySrc.includes('htmlFor="community-restaurant-select"') &&
    communitySrc.includes('htmlFor={`comment-text-${post.id}`}') &&
    communitySrc.includes('htmlFor={`comment-handle-${post.id}`}') &&
    communitySrc.includes('<DisclosureButton') &&
    communitySrc.includes('<StatusAlert'),
  'CommunityView must include programmatic labels, DisclosureButton, and StatusAlert'
);

const liveRegionSrc = read('src/components/ui/LiveRegion.jsx');
assert.ok(
  liveRegionSrc.includes("role={role}") && liveRegionSrc.includes('aria-live={politeness}'),
  'LiveRegion must expose role and aria-live'
);

const progressBarSrc = read('src/components/ui/ProgressBar.jsx');
assert.ok(
  progressBarSrc.includes('role="progressbar"') &&
    progressBarSrc.includes('aria-valuenow') &&
    progressBarSrc.includes('aria-valuemin') &&
    progressBarSrc.includes('aria-valuemax') &&
    progressBarSrc.includes('aria-label'),
  'ProgressBar must expose full progressbar ARIA semantics'
);

console.log('ALL FRONTEND UX, A11Y, CONTRAST & PERFORMANCE CHECKS PASSED');
