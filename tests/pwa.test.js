import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

// 1. Validate Web App Manifest
const manifestPath = path.join(rootDir, 'public', 'manifest.webmanifest');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

assert.equal(manifest.display, 'standalone', 'Manifest display must be standalone');
assert.equal(manifest.start_url, '/', 'Manifest start_url must be /');
assert.ok(manifest.name && manifest.short_name, 'Manifest must define name and short_name');
assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3, 'Manifest must include icons');

const sizes = new Set(manifest.icons.map((i) => i.sizes));
assert.ok(sizes.has('192x192'), 'Manifest must include 192x192 icon');
assert.ok(sizes.has('512x512'), 'Manifest must include 512x512 icon');
assert.ok(
  manifest.icons.some((i) => i.purpose === 'maskable'),
  'Manifest must include a maskable icon'
);

for (const icon of manifest.icons) {
  const iconFile = path.join(rootDir, 'public', icon.src.replace(/^\//, ''));
  assert.ok(fs.existsSync(iconFile), `Missing icon file: ${icon.src}`);
  const header = fs.readFileSync(iconFile).subarray(0, 8);
  assert.deepEqual(
    [...header],
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    `Icon ${icon.src} must be a valid PNG`
  );
}

// 2. Validate Service Worker exists
const swPath = path.join(rootDir, 'public', 'sw.js');
const swSource = fs.readFileSync(swPath, 'utf8');
assert.ok(swSource.includes("'/api/'"), 'SW must explicitly bypass /api/ cache');

// 3. Validate server.js API key hygiene & photo proxy regex
const serverSource = fs.readFileSync(path.join(rootDir, 'server.js'), 'utf8');
assert.ok(
  !serverSource.includes('key=${placesApiKey}'),
  'server.js must not embed placesApiKey in client photo URLs'
);
assert.ok(
  !serverSource.includes('process.env.GEMINI_API_KEY || process.env.PLACES_API_KEY'),
  'getGenAI must not fall back to PLACES_API_KEY'
);

const regexMatch = serverSource.match(/const PLACE_PHOTO_NAME_REGEX = (\/.+\/);/);
assert.ok(regexMatch, 'server.js must define PLACE_PHOTO_NAME_REGEX');
const photoRegex = new RegExp(regexMatch[1].slice(1, -1));
assert.equal(photoRegex.test('places/ChIJ123_abc/photos/AUc7tX_99'), true);
assert.equal(photoRegex.test('places/../secrets/photos/abc'), false);
assert.equal(photoRegex.test('https://evil.com/places/1/photos/2'), false);

// 4. Validate index.html PWA hooks and zoom accessibility
const htmlSource = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
assert.ok(htmlSource.includes('rel="manifest"'), 'index.html must link manifest');
assert.ok(!htmlSource.includes('user-scalable=no'), 'index.html must not lock pinch-to-zoom');

console.log('ALL PWA & SECURITY CHECKS PASSED');
