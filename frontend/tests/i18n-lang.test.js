import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

console.log('--- Starting Frontend A11y Viewport & i18n Lang Sync Tests ---');

// Mock minimal browser globals before importing i18n.js
const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
  clear: () => storage.clear(),
};
globalThis.document = {
  documentElement: { lang: 'en' },
};

// Test 1: Verify viewport meta tag allows pinch-to-zoom and index.css keeps touch-action: manipulation
const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const viewportMatch = indexHtml.match(/<meta\s+name="viewport"\s+content="([^"]+)"\s*\/?>/i);
assert.ok(viewportMatch, 'Expected <meta name="viewport"> in frontend/index.html');
assert.equal(viewportMatch[1], 'width=device-width, initial-scale=1.0');
assert.ok(!viewportMatch[1].includes('maximum-scale'), 'Viewport must not restrict maximum-scale');
assert.ok(!viewportMatch[1].includes('user-scalable=no'), 'Viewport must not set user-scalable=no');

const indexCss = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
assert.ok(
  indexCss.includes('touch-action: manipulation;'),
  'Expected touch-action: manipulation to remain in frontend/src/index.css',
);
console.log('Test 1 (Viewport meta & touch-action): PASS');

// Test 2: Verify document.documentElement.lang initializes to active i18n.language ("id" by default)
const { default: i18n } = await import('../src/config/i18n.js');
assert.equal(i18n.language, 'id');
assert.equal(globalThis.document.documentElement.lang, 'id');
console.log('Test 2 (Initial documentElement.lang sync to "id"): PASS');

// Test 3: Verify toggling between "id" and "en" updates document.documentElement.lang
await i18n.changeLanguage('en');
assert.equal(i18n.language, 'en');
assert.equal(globalThis.document.documentElement.lang, 'en');

await i18n.changeLanguage('id');
assert.equal(i18n.language, 'id');
assert.equal(globalThis.document.documentElement.lang, 'id');
console.log('Test 3 (Toggling between "id" and "en" updates documentElement.lang): PASS');

console.log('--- All Frontend A11y Viewport & i18n Lang Sync Tests Passed! ---');
