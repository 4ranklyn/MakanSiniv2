import crypto from 'node:crypto';

const DEFAULT_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars (exact divisor of 256)

function toBase64Url(input) {
  return Buffer.from(input)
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

function signHmac(data, secret) {
  return crypto.createHmac('sha256', secret).update(data).digest();
}

export function createSessionManager({
  secret = process.env.SESSION_SECRET,
  isProduction = process.env.NODE_ENV === 'production',
  ttlSeconds = DEFAULT_SESSION_TTL_SECONDS,
} = {}) {
  const trimmedSecret = typeof secret === 'string' ? secret.trim() : '';
  let resolvedSecret = trimmedSecret;

  if (!resolvedSecret) {
    if (isProduction) {
      resolvedSecret = null; // Fail closed in production
    } else {
      resolvedSecret = crypto.randomBytes(32).toString('hex');
    }
  }

  function isConfigured() {
    return typeof resolvedSecret === 'string' && resolvedSecret.length > 0;
  }

  function issueToken(userId = crypto.randomUUID(), customTtlSeconds = ttlSeconds) {
    if (!isConfigured()) {
      throw new Error('SESSION_SECRET must be configured in production');
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const exp = nowSec + Math.max(1, Math.floor(customTtlSeconds));
    const payload = {
      sub: userId,
      iat: nowSec,
      exp,
    };
    const payloadB64 = toBase64Url(JSON.stringify(payload));
    const sigB64 = toBase64Url(signHmac(payloadB64, resolvedSecret));
    return {
      token: `${payloadB64}.${sigB64}`,
      userId,
      expiresAt: new Date(exp * 1000).toISOString(),
      exp,
    };
  }

  function verifyToken(token, nowMs = Date.now()) {
    if (!isConfigured()) return null;
    if (typeof token !== 'string' || !token) return null;

    const parts = token.split('.');
    if (parts.length !== 2) return null;

    const [payloadB64, sigB64] = parts;
    if (!payloadB64 || !sigB64) return null;

    const providedSig = fromBase64Url(sigB64);
    if (!providedSig) return null;

    const expectedSig = signHmac(payloadB64, resolvedSecret);
    if (
      providedSig.length !== expectedSig.length ||
      !crypto.timingSafeEqual(providedSig, expectedSig)
    ) {
      return null;
    }

    const payloadBuf = fromBase64Url(payloadB64);
    if (!payloadBuf) return null;

    let payload;
    try {
      payload = JSON.parse(payloadBuf.toString('utf8'));
    } catch {
      return null;
    }

    if (
      !payload ||
      typeof payload.sub !== 'string' ||
      !payload.sub.trim() ||
      typeof payload.exp !== 'number' ||
      !Number.isFinite(payload.exp)
    ) {
      return null;
    }

    const nowSec = Math.floor(nowMs / 1000);
    if (payload.exp <= nowSec) {
      return null;
    }

    return payload;
  }

  function middleware(req, res, next) {
    if (!isConfigured()) {
      return res.status(503).json({ error: 'Authentication service not configured' });
    }
    const authHeader = req.headers.authorization;
    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const rawToken = authHeader.slice(7).trim();
    const payload = verifyToken(rawToken);
    if (!payload) {
      return res.status(401).json({ error: 'Invalid or expired session token' });
    }
    req.userId = payload.sub;
    return next();
  }

  return {
    isConfigured,
    issueToken,
    verifyToken,
    middleware,
    getSecretForSubkey: () => resolvedSecret,
  };
}

export function generateRoomCode(existingRooms = new Map()) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const bytes = crypto.randomBytes(6);
    let code = '';
    for (let i = 0; i < 6; i++) {
      // ROOM_CODE_ALPHABET.length === 32, so (byte & 31) is uniform with zero modulo bias
      code += ROOM_CODE_ALPHABET[bytes[i] & 31];
    }
    if (!existingRooms.has(code)) {
      return code;
    }
  }
  const fallbackBytes = crypto.randomBytes(8);
  let fallback = '';
  for (let i = 0; i < 8; i++) {
    fallback += ROOM_CODE_ALPHABET[fallbackBytes[i] & 31];
  }
  return fallback;
}
