import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';

export const ALLOWED_PHOTO_CONTENT_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export const MAX_PHOTO_RESPONSE_BYTES = 10 * 1024 * 1024; // 10 MiB hard cap
export const DEFAULT_PHOTO_CACHE_MAX_BYTES = 64 * 1024 * 1024; // 64 MiB total LRU budget
export const DEFAULT_PHOTO_CACHE_MAX_ENTRY_BYTES = 2 * 1024 * 1024; // 2 MiB per-entry cap
export const DEFAULT_PHOTO_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
export const DEFAULT_PHOTO_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes
export const MAX_PHOTO_REDIRECTS = 5;
export const DEFAULT_PHOTO_UPSTREAM_TIMEOUT_MS = 15_000;

export function createPhotoAgents() {
  const httpAgent = new http.Agent({
    keepAlive: true,
    maxSockets: 64,
    maxFreeSockets: 32,
  });
  const httpsAgent = new https.Agent({
    keepAlive: true,
    maxSockets: 64,
    maxFreeSockets: 32,
  });
  return { httpAgent, httpsAgent };
}

function toBase64Url(buf) {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]+$/.test(str)) {
    return null;
  }
  const padLen = (4 - (str.length % 4)) % 4;
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  try {
    return Buffer.from(padded, 'base64');
  } catch {
    return null;
  }
}

export function computePhotoSignature(photoName, expSec, secret) {
  return crypto
    .createHmac('sha256', secret)
    .update(`photo:${photoName}:${expSec}`)
    .digest();
}

export function signPhotoUrl(
  photoName,
  secret,
  ttlSeconds = DEFAULT_PHOTO_TOKEN_TTL_SECONDS,
  nowMs = Date.now()
) {
  if (!secret || !photoName) return '';
  const exp = Math.floor(nowMs / 1000) + Math.max(1, Math.floor(ttlSeconds));
  const token = toBase64Url(computePhotoSignature(photoName, exp, secret));
  return `/api/places/photo?name=${encodeURIComponent(photoName)}&exp=${exp}&token=${token}`;
}

export function verifyPhotoToken({ name, exp, token, secret, nowMs = Date.now() }) {
  if (!secret || typeof name !== 'string' || !name) return false;
  if (typeof token !== 'string' || !token) return false;

  const expNum = typeof exp === 'number' ? exp : Number(exp);
  if (!Number.isInteger(expNum) || expNum <= Math.floor(nowMs / 1000)) {
    return false;
  }

  const provided = fromBase64Url(token);
  if (!provided) return false;

  const expected = computePhotoSignature(name, expNum, secret);
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(provided, expected);
}

export function normalizeContentType(headerValue) {
  if (typeof headerValue !== 'string') return '';
  return headerValue.split(';')[0].trim().toLowerCase();
}

export class PhotoLRUCache {
  constructor({
    maxBytes = DEFAULT_PHOTO_CACHE_MAX_BYTES,
    maxEntryBytes = DEFAULT_PHOTO_CACHE_MAX_ENTRY_BYTES,
    ttlMs = DEFAULT_PHOTO_CACHE_TTL_MS,
  } = {}) {
    this.maxBytes = maxBytes;
    this.maxEntryBytes = maxEntryBytes;
    this.ttlMs = ttlMs;
    this.entries = new Map();
    this.totalBytes = 0;
  }

  get(key, nowMs = Date.now()) {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= nowMs) {
      this.entries.delete(key);
      this.totalBytes -= entry.size;
      return null;
    }
    // Refresh LRU order
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry;
  }

  set(key, { buffer, contentType }, nowMs = Date.now()) {
    if (!Buffer.isBuffer(buffer)) return false;
    const size = buffer.length;
    if (size === 0 || size > this.maxEntryBytes || size > this.maxBytes) {
      return false;
    }

    const existing = this.entries.get(key);
    if (existing) {
      this.entries.delete(key);
      this.totalBytes -= existing.size;
    }

    while (this.totalBytes + size > this.maxBytes && this.entries.size > 0) {
      const oldestKey = this.entries.keys().next().value;
      const oldest = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      this.totalBytes -= oldest.size;
    }

    this.entries.set(key, {
      buffer,
      contentType,
      size,
      expiresAt: nowMs + this.ttlMs,
    });
    this.totalBytes += size;
    return true;
  }

  clear() {
    this.entries.clear();
    this.totalBytes = 0;
  }
}

/**
 * Executes an HTTP/HTTPS GET using pooled keep-alive agents, following up to
 * MAX_PHOTO_REDIRECTS redirects while stripping X-Goog-Api-Key on cross-host hops.
 * Resolves with an IncomingMessage stream (`res`) and cleanup function.
 */
export function openPooledUpstreamStream({
  initialUrl,
  apiKey,
  agents,
  timeoutMs = DEFAULT_PHOTO_UPSTREAM_TIMEOUT_MS,
  maxRedirects = MAX_PHOTO_REDIRECTS,
}) {
  const initialHost = new URL(initialUrl).host;

  function requestOnce(currentUrl, redirectsLeft) {
    return new Promise((resolve, reject) => {
      let parsed;
      try {
        parsed = new URL(currentUrl);
      } catch {
        return reject(new Error('Invalid upstream URL'));
      }

      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return reject(new Error('Unsupported upstream protocol'));
      }

      const isHttps = parsed.protocol === 'https:';
      const mod = isHttps ? https : http;
      const agent = isHttps ? agents.httpsAgent : agents.httpAgent;

      const headers = {};
      if (parsed.host === initialHost && apiKey) {
        headers['X-Goog-Api-Key'] = apiKey;
      }

      let settled = false;
      const req = mod.request(
        parsed,
        {
          method: 'GET',
          agent,
          headers,
        },
        (upstreamRes) => {
          const status = upstreamRes.statusCode || 502;
          const location = upstreamRes.headers.location;
          if (
            status >= 300 &&
            status < 400 &&
            location &&
            redirectsLeft > 0
          ) {
            upstreamRes.resume();
            clearTimeout(timer);
            settled = true;
            let nextUrl;
            try {
              nextUrl = new URL(location, currentUrl).toString();
            } catch {
              return reject(new Error('Invalid redirect location'));
            }
            return resolve(requestOnce(nextUrl, redirectsLeft - 1));
          }

          clearTimeout(timer);
          settled = true;
          return resolve(upstreamRes);
        }
      );

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          req.destroy(new Error(`Photo upstream timed out after ${timeoutMs}ms`));
        }
      }, timeoutMs);

      req.on('error', (err) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(err);
        }
      });

      req.end();
    });
  }

  return requestOnce(initialUrl, maxRedirects);
}

export function createPhotoProxy({
  cacheMaxBytes = Number(process.env.PHOTO_CACHE_MAX_BYTES) || DEFAULT_PHOTO_CACHE_MAX_BYTES,
  cacheMaxEntryBytes = Number(process.env.PHOTO_CACHE_MAX_ENTRY_BYTES) || DEFAULT_PHOTO_CACHE_MAX_ENTRY_BYTES,
  cacheTtlMs = Number(process.env.PHOTO_CACHE_TTL_MS) || DEFAULT_PHOTO_CACHE_TTL_MS,
  maxResponseBytes = MAX_PHOTO_RESPONSE_BYTES,
  upstreamTimeoutMs = DEFAULT_PHOTO_UPSTREAM_TIMEOUT_MS,
  upstreamBaseUrl = 'https://places.googleapis.com',
  agents = createPhotoAgents(),
  openStream = openPooledUpstreamStream,
} = {}) {
  const cache = new PhotoLRUCache({
    maxBytes: cacheMaxBytes,
    maxEntryBytes: cacheMaxEntryBytes,
    ttlMs: cacheTtlMs,
  });
  const inFlight = new Map();

  function buildUpstreamUrl(photoName) {
    const base = upstreamBaseUrl.replace(/\/+$/, '');
    return `${base}/v1/${photoName}/media?maxHeightPx=800&maxWidthPx=800`;
  }

  async function fetchCacheableOrProbe(photoName, apiKey) {
    const upstreamRes = await openStream({
      initialUrl: buildUpstreamUrl(photoName),
      apiKey,
      agents,
      timeoutMs: upstreamTimeoutMs,
    });

    const status = upstreamRes.statusCode || 502;
    if (status < 200 || status >= 300) {
      upstreamRes.resume();
      return { kind: 'error', status: status === 404 ? 404 : 502 };
    }

    const contentType = normalizeContentType(upstreamRes.headers['content-type']);
    if (!ALLOWED_PHOTO_CONTENT_TYPES.has(contentType)) {
      upstreamRes.destroy();
      return { kind: 'error', status: 502, reason: 'unsupported_content_type' };
    }

    const contentLengthHeader = upstreamRes.headers['content-length'];
    const declaredLength = contentLengthHeader ? Number(contentLengthHeader) : NaN;
    if (Number.isFinite(declaredLength) && declaredLength > maxResponseBytes) {
      upstreamRes.destroy();
      return { kind: 'error', status: 502, reason: 'response_too_large' };
    }

    // If declared larger than cache entry cap (but <= 10 MiB), stream directly without buffering in cache
    if (Number.isFinite(declaredLength) && declaredLength > cache.maxEntryBytes) {
      return {
        kind: 'stream',
        contentType,
        upstreamRes,
        initialChunks: [],
        initialBytes: 0,
      };
    }

    // Read up to cache.maxEntryBytes; if stream exceeds it, hand off to bounded streaming
    return new Promise((resolve) => {
      const chunks = [];
      let total = 0;
      let handedOff = false;

      const onData = (chunk) => {
        total += chunk.length;
        if (total > maxResponseBytes) {
          upstreamRes.off('data', onData);
          upstreamRes.off('end', onEnd);
          upstreamRes.off('error', onError);
          upstreamRes.destroy();
          handedOff = true;
          resolve({ kind: 'error', status: 502, reason: 'response_too_large' });
          return;
        }
        chunks.push(chunk);
        if (total > cache.maxEntryBytes) {
          upstreamRes.pause();
          upstreamRes.off('data', onData);
          upstreamRes.off('end', onEnd);
          upstreamRes.off('error', onError);
          handedOff = true;
          resolve({
            kind: 'stream',
            contentType,
            upstreamRes,
            initialChunks: chunks,
            initialBytes: total,
          });
        }
      };

      const onEnd = () => {
        if (handedOff) return;
        const buffer = Buffer.concat(chunks, total);
        cache.set(photoName, { buffer, contentType });
        resolve({ kind: 'buffered', contentType, buffer });
      };

      const onError = () => {
        if (handedOff) return;
        resolve({ kind: 'error', status: 502, reason: 'upstream_stream_error' });
      };

      upstreamRes.on('data', onData);
      upstreamRes.on('end', onEnd);
      upstreamRes.on('error', onError);
    });
  }

  function sendBoundedStream(res, { contentType, upstreamRes, initialChunks, initialBytes }) {
    return new Promise((resolve) => {
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');

      let sentBytes = 0;
      let aborted = false;

      for (const chunk of initialChunks) {
        sentBytes += chunk.length;
        if (sentBytes > maxResponseBytes) {
          aborted = true;
          upstreamRes.destroy();
          if (!res.headersSent) {
            res.status(502).json({ error: 'Photo exceeds maximum allowed size' });
          } else {
            res.destroy();
          }
          return resolve();
        }
        res.write(chunk);
      }

      if (initialBytes > maxResponseBytes) {
        aborted = true;
        upstreamRes.destroy();
        res.destroy();
        return resolve();
      }

      upstreamRes.on('data', (chunk) => {
        if (aborted) return;
        sentBytes += chunk.length;
        if (sentBytes > maxResponseBytes) {
          aborted = true;
          upstreamRes.destroy();
          res.destroy();
          return resolve();
        }
        res.write(chunk);
      });

      upstreamRes.on('end', () => {
        if (!aborted) {
          res.end();
        }
        resolve();
      });

      upstreamRes.on('error', () => {
        if (!aborted) {
          aborted = true;
          if (!res.headersSent) {
            res.status(502).json({ error: 'Failed to load photo' });
          } else {
            res.destroy();
          }
        }
        resolve();
      });

      res.on('close', () => {
        if (!upstreamRes.readableEnded) {
          upstreamRes.destroy();
        }
      });

      upstreamRes.resume();
    });
  }

  async function handlePhotoRequest({ photoName, apiKey, res }) {
    // 1. Check LRU cache first
    const cached = cache.get(photoName);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(cached.buffer);
    }

    // 2. Singleflight coalescing for concurrent fetches
    let isLeader = false;
    let flightPromise = inFlight.get(photoName);
    if (!flightPromise) {
      isLeader = true;
      flightPromise = fetchCacheableOrProbe(photoName, apiKey)
        .catch(() => ({ kind: 'error', status: 502, reason: 'upstream_fetch_error' }))
        .finally(() => {
          inFlight.delete(photoName);
        });
      inFlight.set(photoName, flightPromise);
    }

    const result = await flightPromise;

    if (result.kind === 'buffered') {
      res.setHeader('Content-Type', result.contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(result.buffer);
    }

    if (result.kind === 'stream') {
      if (isLeader) {
        return sendBoundedStream(res, result);
      }
      // Secondary waiter for a >2 MiB non-cacheable stream opens its own bounded stream
      const direct = await fetchCacheableOrProbe(photoName, apiKey).catch(() => ({
        kind: 'error',
        status: 502,
      }));
      if (direct.kind === 'stream') {
        return sendBoundedStream(res, direct);
      }
      if (direct.kind === 'buffered') {
        res.setHeader('Content-Type', direct.contentType);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.send(direct.buffer);
      }
      return res.status(direct.status || 502).json({ error: 'Failed to load photo' });
    }

    if (result.status === 404) {
      return res.status(404).end();
    }
    return res.status(502).json({ error: 'Failed to load photo' });
  }

  return {
    cache,
    agents,
    inFlight,
    handlePhotoRequest,
  };
}
