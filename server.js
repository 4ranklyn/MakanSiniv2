import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import {
  createDefaultTelemetryStore,
  estimatePipelineCostUsd,
  validateEventPayload,
} from './server/telemetry.js';

const telemetry = createDefaultTelemetryStore();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const HOST = '0.0.0.0';

// Lazy initialized Gemini client
let genAIClient = null;
function getGenAI() {
  const key = process.env.GEMINI_API_KEY;
  if (!genAIClient && key) {
    genAIClient = new GoogleGenAI({ apiKey: key });
  }
  return genAIClient;
}

// Resilient Gemini Model Fallback Ladder (verified stable IDs, ordered by capability and latency)
const GEMINI_MODEL_LADDER = [
  ...(process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL.trim()] : []),
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-flash-latest',
].filter(Boolean);

async function callGeminiWithTimeout(ai, options, timeoutMs = 6000) {
  let lastError = null;
  const preferredModel = options.model || GEMINI_MODEL_LADDER[0];
  const modelsToTry = [
    preferredModel,
    ...GEMINI_MODEL_LADDER.filter((m) => m !== preferredModel),
  ];

  for (const modelName of modelsToTry) {
    try {
      const response = await Promise.race([
        ai.models.generateContent({ ...options, model: modelName }),
        new Promise((_, reject) =>
          setTimeout(
            () => reject(new Error(`Gemini (${modelName}) timed out after ${timeoutMs}ms`)),
            timeoutMs
          )
        ),
      ]);
      return response;
    } catch (err) {
      lastError = err;
      console.warn(
        `[Gemini Fallback] Model ${modelName} failed: ${err.message}. Attempting next model in fallback ladder...`
      );
    }
  }
  throw lastError;
}

// ==========================================
// In-Memory Database
// ==========================================
const db = {
  users: new Map([
    [
      'mock_user_123',
      {
        id: 'mock_user_123',
        email: 'guest@makansini.com',
        name: 'Guest User',
        pictureUrl: 'https://www.gravatar.com/avatar/00000000000000000000000000000000?d=mp&f=y',
        createdAt: new Date().toISOString(),
      },
    ],
  ]),
  swipeHistory: [],
  vibeRooms: new Map(),
  roomMembers: [],
  roomSwipes: [],
  communityPosts: [
    {
      id: 'post-init-1',
      userId: 'mock_user_123',
      userName: 'FoodieSolo',
      restaurantId: 'rest_soto_ayam',
      restaurantName: 'Soto Ayam Kampung Pak Slamet',
      reviewText: 'Kuah beningnya super gurih dan koya-nya berlimpah! Pas banget pas lagi butuh yang anget-anget.',
      createdAt: new Date(Date.now() - 3600000 * 2).toISOString(),
    },
    {
      id: 'post-init-2',
      userId: 'mock_user_123',
      userName: 'NongkrongKuy',
      restaurantId: 'rest_kopi_ruang',
      restaurantName: 'Ruang Kopi & Eatery',
      reviewText: 'Tempatnya estetik banget buat nugas, wifinya kenceng dan kopi susu pandannya juara.',
      createdAt: new Date(Date.now() - 3600000 * 5).toISOString(),
    },
    {
      id: 'post-init-3',
      userId: 'mock_user_123',
      userName: 'RasaNusantara',
      restaurantId: 'rest_ayam_bakar',
      restaurantName: 'Ayam Bakar Madu Wong Solo',
      reviewText: 'Bumbu madunya meresap sampai ke tulang, sambal koreknya nampol tapi bikin nagih terus!',
      createdAt: new Date(Date.now() - 3600000 * 12).toISOString(),
    },
  ],
  postComments: [
    {
      id: 1,
      postId: 'post-init-1',
      userId: 'mock_user_123',
      userName: 'KulinerHunter',
      commentText: 'Wah setuju banget, porsinya juga pas di kantong mahasiswa!',
      createdAt: new Date(Date.now() - 3600000).toISOString(),
    },
  ],
};

// ==========================================
// Geographic Utilities
// ==========================================
function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371.0; // km
  const dLat = ((lat2 - lat1) * Math.PI) / 180.0;
  const dLon = ((lon2 - lon1) * Math.PI) / 180.0;
  const rLat1 = (lat1 * Math.PI) / 180.0;
  const rLat2 = (lat2 * Math.PI) / 180.0;

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.sin(dLon / 2) * Math.sin(dLon / 2) * Math.cos(rLat1) * Math.cos(rLat2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function parseLanguage(req) {
  const lang = req.query.lang;
  if (lang && typeof lang === 'string') {
    const l = lang.trim().toLowerCase();
    if (l === 'en' || l.startsWith('en-')) return 'en';
    if (l === 'id' || l.startsWith('id-')) return 'id';
  }
  const accept = req.headers['accept-language'];
  if (accept) {
    const parts = accept.split(',');
    for (const p of parts) {
      const locale = p.trim().toLowerCase().split(';')[0];
      if (locale === 'en' || locale.startsWith('en-')) return 'en';
      if (locale === 'id' || locale.startsWith('id-')) return 'id';
    }
  }
  return 'id';
}

function generateRoomCode() {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let i = 0; i < 10; i++) {
    let code = '';
    for (let j = 0; j < 6; j++) {
      code += charset[Math.floor(Math.random() * charset.length)];
    }
    if (!db.vibeRooms.has(code)) return code;
  }
  return 'R' + Math.floor(10000 + Math.random() * 90000);
}

// Taste Profile builder
function buildTasteProfile(userId) {
  const liked = db.swipeHistory
    .filter((h) => h.userId === userId && h.action === 'like')
    .slice(-30)
    .map((h) => h.restaurantName);

  const disliked = db.swipeHistory
    .filter((h) => h.userId === userId && h.action === 'dislike')
    .slice(-30)
    .map((h) => h.restaurantName);

  if (liked.length === 0 && disliked.length === 0) return '';

  let profile = '';
  if (liked.length > 0) {
    profile += `User ini menyukai karakteristik dari tempat-tempat berikut: [${liked.join(', ')}]`;
  }
  if (disliked.length > 0) {
    if (profile.length > 0) profile += ' dan ';
    profile += `tidak menyukai tempat-tempat berikut: [${disliked.join(', ')}]`;
  }
  profile += '. Gunakan informasi ini sebagai bobot tambahan untuk memprioritaskan rekomendasi makanan yang sesuai dengan preferensi historis mereka tanpa mengabaikan craving saat ini.';
  return profile;
}

// Fallback Curated Places (when Google Places API is unavailable or returns 0 results)
function generateFallbackPlaces(craving, lat, lng, maxDist = 10.0, priceLevels = []) {
  const templates = [
    {
      name: 'Warung Soto Ayam Seger & Koya',
      category: 'Heavy Meal',
      budget: 'LOW',
      priceLevel: 1,
      rating: 4.8,
      offsetLat: 0.003,
      offsetLng: 0.004,
      image: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=800&q=80',
    },
    {
      name: 'Kopi Kenangan & Ruang Temu',
      category: 'Caffeine',
      budget: 'MED',
      priceLevel: 2,
      rating: 4.7,
      offsetLat: -0.002,
      offsetLng: 0.005,
      image: 'https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?auto=format&fit=crop&w=800&q=80',
    },
    {
      name: 'Ayam Geprek Sambal Korek Juara',
      category: 'Heavy Meal',
      budget: 'LOW',
      priceLevel: 1,
      rating: 4.6,
      offsetLat: 0.005,
      offsetLng: -0.003,
      image: 'https://images.unsplash.com/photo-1626082927389-6cd097cdc6ec?auto=format&fit=crop&w=800&q=80',
    },
    {
      name: 'Bistro & Grill Artisan Steakhouse',
      category: 'Heavy Meal',
      budget: 'HIGH',
      priceLevel: 3,
      rating: 4.9,
      offsetLat: -0.006,
      offsetLng: -0.005,
      image: 'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=800&q=80',
    },
    {
      name: 'Bakso Malang Komplit & Pangsit',
      category: 'Vibe / Snack',
      budget: 'LOW',
      priceLevel: 1,
      rating: 4.5,
      offsetLat: 0.008,
      offsetLng: 0.002,
      image: 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=800&q=80',
    },
    {
      name: 'Mie Ramen Hakata & Gyoza',
      category: 'Heavy Meal',
      budget: 'MED',
      priceLevel: 2,
      rating: 4.7,
      offsetLat: 0.004,
      offsetLng: 0.009,
      image: 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=800&q=80',
    },
    {
      name: 'Martabak Manis & Telur Spesial',
      category: 'Vibe / Snack',
      budget: 'MED',
      priceLevel: 2,
      rating: 4.6,
      offsetLat: -0.004,
      offsetLng: -0.008,
      image: 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=800&q=80',
    },
    {
      name: 'Nasi Padang Sederhana Bintaro',
      category: 'Heavy Meal',
      budget: 'MED',
      priceLevel: 2,
      rating: 4.8,
      offsetLat: 0.001,
      offsetLng: -0.006,
      image: 'https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=800&q=80',
    },
    {
      name: 'Senja Garden Cafe & Eatery',
      category: 'Caffeine',
      budget: 'HIGH',
      priceLevel: 3,
      rating: 4.6,
      offsetLat: -0.009,
      offsetLng: 0.007,
      image: 'https://images.unsplash.com/photo-1554118811-1e0d58224f24?auto=format&fit=crop&w=800&q=80',
    },
    {
      name: 'Angkringan Mas Bro & Sate Usus',
      category: 'Vibe / Snack',
      budget: 'LOW',
      priceLevel: 1,
      rating: 4.5,
      offsetLat: 0.007,
      offsetLng: -0.009,
      image: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=800&q=80',
    },
  ];

  const results = [];
  for (let i = 0; i < templates.length; i++) {
    const t = templates[i];
    if (priceLevels && priceLevels.length > 0 && !priceLevels.includes(t.priceLevel)) {
      continue;
    }
    const rLat = lat + t.offsetLat;
    const rLng = lng + t.offsetLng;
    const dist = haversine(lat, lng, rLat, rLng);
    if (dist <= maxDist) {
      results.push({
        id: `fb_rest_${i + 1}`,
        name: t.name,
        rating: t.rating,
        distance: parseFloat(dist.toFixed(2)),
        address: `Jl. Kuliner No. ${i * 12 + 7}`,
        latitude: rLat,
        longitude: rLng,
        mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(t.name)}`,
        imageUrl: t.image,
      });
    }
  }

  return results;
}

// ==========================================
// Recommendation Pipeline
// ==========================================
async function runRecommendationPipeline({
  craving,
  lat,
  lng,
  maxDistance,
  priceLevels,
  lang,
  tasteProfile,
  sessionId = null,
  mode = 'solo',
}) {
  const pipelineStart = Date.now();
  const maxDist = maxDistance && maxDistance > 0 ? maxDistance : 10.0;
  const placesApiKey = process.env.PLACES_API_KEY;
  const ai = getGenAI();

  // Step A: Sustenance Vector via Gemini
  let extractedTags = craving;
  const extractStart = Date.now();
  let geminiExtractUsed = false;
  let geminiExtractFallback = !ai;
  let geminiExtractError = ai ? null : 'missing_api_key';
  if (ai) {
    try {
      const baseInstruction =
        lang === 'en'
          ? "Extract the craving string into a maximum of 3 food keywords (tags) representing nouns or adjectives, separated by commas. Format: only words separated by commas, no other text. Example: 'craving warm noodles' -> 'noodles, soup, warm'. Ignore price/distance."
          : "Extract the craving string into a maximum of 3 food keywords (tags) representing nouns or adjectives, separated by commas. Format: only words separated by commas, no other text. Example: 'pengen soto anget' -> 'soto, sup, hangat'. Abaikan harga/jarak.";

      const prompt = tasteProfile ? `${baseInstruction}\n\nContext: ${tasteProfile}\n\nCraving: ${craving}` : `${baseInstruction}\n\nCraving: ${craving}`;

      const res = await callGeminiWithTimeout(ai, {
        model: GEMINI_MODEL_LADDER[0],
        contents: prompt,
      }, 6000);
      if (res && res.text) {
        extractedTags = res.text.trim();
        geminiExtractUsed = true;
      } else {
        geminiExtractFallback = true;
        geminiExtractError = 'empty_response';
      }
    } catch (err) {
      geminiExtractFallback = true;
      geminiExtractError = String(err?.message || 'unknown_error').slice(0, 120);
      console.warn('[Pipeline] Gemini tag extraction failed, falling back to raw craving:', err.message);
    }
  }
  const extractMs = Date.now() - extractStart;

  // Step B: Places Search (Google Places API New or Fallback)
  let candidates = [];
  const placesStart = Date.now();
  let dataSource = 'mock';
  let placesFallbackReason = placesApiKey ? null : 'missing_api_key';
  let zeroResult = false;

  if (placesApiKey) {
    try {
      const priceLevelsMap = [];
      if (priceLevels && priceLevels.length > 0) {
        for (const p of priceLevels) {
          if (p === 1) priceLevelsMap.push('PRICE_LEVEL_INEXPENSIVE');
          if (p === 2) priceLevelsMap.push('PRICE_LEVEL_MODERATE');
          if (p === 3) priceLevelsMap.push('PRICE_LEVEL_EXPENSIVE');
          if (p === 4) priceLevelsMap.push('PRICE_LEVEL_VERY_EXPENSIVE');
        }
      }

      const placesReq = {
        textQuery: extractedTags,
        locationBias: {
          circle: {
            center: { latitude: lat, longitude: lng },
            radius: 5000.0,
          },
        },
        maxResultCount: 20,
        includedType: 'restaurant',
      };
      if (priceLevelsMap.length > 0) {
        placesReq.priceLevels = priceLevelsMap;
      }

      const resp = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': placesApiKey,
          'X-Goog-FieldMask':
            'places.id,places.displayName,places.rating,places.formattedAddress,places.location,places.googleMapsUri,places.photos',
        },
        body: JSON.stringify(placesReq),
      });

      if (resp.ok) {
        const data = await resp.json();
        if (data.places && data.places.length > 0) {
          for (const p of data.places) {
            const pLat = p.location?.latitude || lat;
            const pLng = p.location?.longitude || lng;
            const dist = haversine(lat, lng, pLat, pLng);
            if (dist <= maxDist) {
              let photoURL = '';
              if (p.photos && p.photos.length > 0 && p.photos[0].name) {
                photoURL = `/api/places/photo?name=${encodeURIComponent(p.photos[0].name)}`;
              }
              candidates.push({
                item: {
                  id: p.id || crypto.randomUUID(),
                  name: p.displayName?.text || 'Restaurant',
                  rating: p.rating || 4.5,
                  distance: parseFloat(dist.toFixed(2)),
                  address: p.formattedAddress || '',
                  latitude: pLat,
                  longitude: pLng,
                  mapsUrl: p.googleMapsUri || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.displayName?.text || 'Food')}`,
                  imageUrl: photoURL,
                },
                dist,
              });
            }
          }
        }
        if (candidates.length > 0) {
          dataSource = 'places';
          placesFallbackReason = null;
        } else {
          zeroResult = true;
          placesFallbackReason = 'zero_nearby_results';
        }
      } else {
        placesFallbackReason = `http_${resp.status}`;
      }
    } catch (err) {
      placesFallbackReason = 'network_error';
      console.warn('[Pipeline] Google Places search failed:', err.message);
    }
  }
  const placesMs = Date.now() - placesStart;

  // Fallback candidates if Google Places API is not configured or returned no nearby results
  if (candidates.length === 0) {
    const fallbacks = generateFallbackPlaces(craving, lat, lng, maxDist, priceLevels);
    for (const f of fallbacks) {
      candidates.push({ item: f, dist: f.distance });
    }
  }

  // Step D: Semantic Reranking with Gemini
  const contextScores = new Map();
  for (const c of candidates) {
    contextScores.set(c.item.id, 5.0);
  }

  const rerankStart = Date.now();
  let geminiRerankUsed = false;
  let geminiRerankFallback = !ai;
  let geminiRerankError = ai ? null : 'missing_api_key';

  if (ai && candidates.length > 0) {
    try {
      const candidateList = candidates
        .map((c, i) => `${i + 1}. ID: "${c.item.id}", Name: "${c.item.name}", Rating: ${c.item.rating}, Dist: ${c.dist.toFixed(2)}km`)
        .join('\n');

      const sysInstruction =
        lang === 'en'
          ? `You are a Semantic Reranker Evaluator for a food recommendation app. Analyze each food place from the candidate list and provide a contextual score (context_score) from 0 to 10 based on how well it matches the user's craving. Return output strictly as a JSON array of objects: [{"id": "...", "context_score": 7.5}]. No markdown code fences.`
          : `Kamu adalah Semantic Reranker Evaluator untuk aplikasi rekomendasi makanan. Analisis setiap tempat makan dari daftar kandidat dan beri skor kontekstual (context_score) dari 0 sampai 10 berdasarkan seberapa cocok tempat tersebut dengan craving pengguna. Kembalikan HANYA JSON array: [{"id": "...", "context_score": 7.5}]. Tanpa markdown code fences.`;

      const prompt = `Craving: "${craving}"\n\nCandidates:\n${candidateList}${tasteProfile ? `\n\nTaste Profile: ${tasteProfile}` : ''}`;

      const res = await callGeminiWithTimeout(ai, {
        model: GEMINI_MODEL_LADDER[0],
        contents: `${sysInstruction}\n\n${prompt}`,
      }, 6000);

      if (res && res.text) {
        let cleanJson = res.text.trim();
        cleanJson = cleanJson.replace(/^```(json)?/i, '').replace(/```$/i, '').trim();
        const parsed = JSON.parse(cleanJson);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item.id && typeof item.context_score === 'number') {
              const clamped = Math.max(0, Math.min(10, item.context_score));
              contextScores.set(item.id, clamped);
            }
          }
          geminiRerankUsed = true;
        } else {
          geminiRerankFallback = true;
          geminiRerankError = 'invalid_json_array';
        }
      } else {
        geminiRerankFallback = true;
        geminiRerankError = 'empty_response';
      }
    } catch (err) {
      geminiRerankFallback = true;
      geminiRerankError = String(err?.message || 'unknown_error').slice(0, 120);
      console.warn('[Pipeline] Semantic reranking Gemini call failed, using default scores:', err.message);
    }
  }
  const rerankMs = Date.now() - rerankStart;

  // Step E: Composite Scoring & Sorting
  const scoredItems = candidates.map((c) => {
    const ctxScore = contextScores.get(c.item.id) ?? 5.0;
    const composite = c.item.rating * 1.0 + ctxScore * 1.5 - c.dist * 0.4;
    return { item: c.item, score: composite };
  });

  scoredItems.sort((a, b) => b.score - a.score);

  const finalItems = scoredItems.slice(0, 10).map((s) => s.item);
  const totalMs = Date.now() - pipelineStart;

  telemetry.recordPipelineRun({
    session_id: sessionId,
    mode,
    extract_ms: extractMs,
    places_ms: placesMs,
    rerank_ms: rerankMs,
    total_ms: totalMs,
    gemini_extract_fallback: geminiExtractFallback,
    gemini_extract_error: geminiExtractError,
    gemini_rerank_fallback: geminiRerankFallback,
    gemini_rerank_error: geminiRerankError,
    extracted_tags: String(extractedTags || '').slice(0, 80),
    data_source: dataSource,
    places_fallback_reason: placesFallbackReason,
    zero_result: zeroResult,
    candidate_count: candidates.length,
    returned_count: finalItems.length,
    est_cost_usd: estimatePipelineCostUsd({
      dataSource,
      geminiExtractUsed,
      geminiRerankUsed,
    }),
  });

  return finalItems;
}

// ==========================================
// Express Application Setup
// ==========================================
const app = express();

app.use(express.json({ limit: '1mb' }));
app.use(express.text({ type: 'text/plain', limit: '64kb' }));

// CORS headers
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept-Language');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

// Mock Auth middleware
const authMiddleware = (req, res, next) => {
  req.userId = 'mock_user_123';
  next();
};

// ==========================================
// API Routes
// ==========================================

// 1. POST /api/recommendations
app.post('/api/recommendations', async (req, res) => {
  try {
    const { latitude, longitude, craving, max_distance, price_levels, session_id } = req.body || {};
    if (!craving || typeof craving !== 'string' || !craving.trim()) {
      return res.status(400).json({ error: 'Craving query text is required' });
    }

    const lat = typeof latitude === 'number' ? latitude : -7.558;
    const lng = typeof longitude === 'number' ? longitude : 110.855;
    const lang = parseLanguage(req);

    const tasteProfile = buildTasteProfile('mock_user_123');

    const results = await runRecommendationPipeline({
      craving: craving.trim(),
      lat,
      lng,
      maxDistance: max_distance,
      priceLevels: price_levels,
      lang,
      tasteProfile,
      sessionId: typeof session_id === 'string' ? session_id : null,
      mode: 'solo',
    });

    res.json(results);
  } catch (err) {
    console.error('Error in /api/recommendations:', err);
    res.status(500).json({ error: 'Failed to fetch recommendations' });
  }
});

// 2. POST /api/history/swipe
app.post('/api/history/swipe', authMiddleware, (req, res) => {
  try {
    const { restaurant_id, restaurant_name, action } = req.body || {};
    if (!restaurant_id || !restaurant_name) {
      return res.status(400).json({ error: 'restaurant_id and restaurant_name are required' });
    }
    const act = (action || '').toLowerCase();
    if (act !== 'like' && act !== 'dislike') {
      return res.status(400).json({ error: "action must be 'like' or 'dislike'" });
    }

    const record = {
      id: db.swipeHistory.length + 1,
      userId: req.userId,
      restaurantId: restaurant_id,
      restaurantName: restaurant_name,
      action: act,
      timestamp: new Date().toISOString(),
    };
    db.swipeHistory.push(record);

    res.status(201).json({ status: 'success', id: record.id });
  } catch (err) {
    console.error('Error in /api/history/swipe:', err);
    res.status(500).json({ error: 'Failed to save swipe history' });
  }
});

// 3. POST /api/rooms/create
app.post('/api/rooms/create', authMiddleware, async (req, res) => {
  try {
    const { latitude, longitude, craving, max_distance, price_levels, session_id } = req.body || {};
    if (!craving || typeof craving !== 'string' || !craving.trim()) {
      return res.status(400).json({ error: 'Craving text is required' });
    }

    const lat = typeof latitude === 'number' ? latitude : -7.558;
    const lng = typeof longitude === 'number' ? longitude : 110.855;
    const lang = parseLanguage(req);

    const tasteProfile = buildTasteProfile(req.userId);

    const results = await runRecommendationPipeline({
      craving: craving.trim(),
      lat,
      lng,
      maxDistance: max_distance,
      priceLevels: price_levels,
      lang,
      tasteProfile,
      sessionId: typeof session_id === 'string' ? session_id : null,
      mode: 'room',
    });

    const roomCode = generateRoomCode();
    const room = {
      id: roomCode,
      creatorId: req.userId,
      cravingContext: craving.trim(),
      latitude: lat,
      longitude: lng,
      isActive: true,
      restaurants: results,
      createdAt: new Date().toISOString(),
    };
    db.vibeRooms.set(roomCode, room);

    db.roomMembers.push({
      id: db.roomMembers.length + 1,
      roomId: roomCode,
      userId: req.userId,
      joinedAt: new Date().toISOString(),
    });

    res.json({
      room_id: roomCode,
      restaurants: results,
    });
  } catch (err) {
    console.error('Error in /api/rooms/create:', err);
    res.status(500).json({ error: 'Failed to create room' });
  }
});

// 4. POST /api/rooms/join
app.post('/api/rooms/join', authMiddleware, (req, res) => {
  try {
    const { room_id } = req.body || {};
    const code = (room_id || '').trim().toUpperCase();
    if (!code) {
      return res.status(400).json({ error: 'room_id is required' });
    }

    const room = db.vibeRooms.get(code);
    if (!room || !room.isActive) {
      return res.status(404).json({ error: 'Room not found or no longer active' });
    }

    const alreadyMember = db.roomMembers.some((m) => m.roomId === code && m.userId === req.userId);
    if (!alreadyMember) {
      db.roomMembers.push({
        id: db.roomMembers.length + 1,
        roomId: code,
        userId: req.userId,
        joinedAt: new Date().toISOString(),
      });
    }

    res.json({
      room_id: code,
      restaurants: room.restaurants,
    });
  } catch (err) {
    console.error('Error in /api/rooms/join:', err);
    res.status(500).json({ error: 'Failed to join room' });
  }
});

// 5. POST /api/rooms/swipe
app.post('/api/rooms/swipe', authMiddleware, (req, res) => {
  try {
    const { room_id, restaurant_id, action } = req.body || {};
    const code = (room_id || '').trim().toUpperCase();
    const act = (action || '').toLowerCase();

    if (!code || !restaurant_id) {
      return res.status(400).json({ error: 'room_id and restaurant_id are required' });
    }
    if (act !== 'like' && act !== 'dislike') {
      return res.status(400).json({ error: "action must be 'like' or 'dislike'" });
    }

    const room = db.vibeRooms.get(code);
    if (!room || !room.isActive) {
      return res.status(404).json({ error: 'Room not found or no longer active' });
    }

    // Upsert swipe
    const existing = db.roomSwipes.find(
      (s) => s.roomId === code && s.userId === req.userId && s.restaurantId === restaurant_id
    );
    if (existing) {
      existing.action = act;
    } else {
      db.roomSwipes.push({
        id: db.roomSwipes.length + 1,
        roomId: code,
        userId: req.userId,
        restaurantId: restaurant_id,
        action: act,
      });
    }

    // Match detection: check if all room members liked this restaurant
    let matchDetected = false;
    let matchedRestaurant = null;

    if (act === 'like') {
      const totalMembers = db.roomMembers.filter((m) => m.roomId === code).length;
      const likeCount = db.roomSwipes.filter(
        (s) => s.roomId === code && s.restaurantId === restaurant_id && s.action === 'like'
      ).length;

      if (totalMembers > 0 && likeCount >= totalMembers) {
        matchDetected = true;
        matchedRestaurant = room.restaurants.find((r) => r.id === restaurant_id) || null;
      }
    }

    res.json({
      match: matchDetected,
      ...(matchedRestaurant ? { restaurant: matchedRestaurant } : {}),
    });
  } catch (err) {
    console.error('Error in /api/rooms/swipe:', err);
    res.status(500).json({ error: 'Failed to record room swipe' });
  }
});

// 6. GET & POST /api/community/posts
app.get('/api/community/posts', (req, res) => {
  const sorted = [...db.communityPosts].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json(sorted);
});

app.post('/api/community/posts', (req, res) => {
  try {
    const { user_name, review_text, restaurant_id, restaurant_name } = req.body || {};
    if (!user_name || !user_name.trim() || !review_text || !review_text.trim()) {
      return res.status(400).json({ error: 'user_name and review_text are required' });
    }

    const post = {
      id: crypto.randomUUID(),
      userId: 'mock_user_123',
      userName: user_name.trim(),
      restaurantId: restaurant_id || '',
      restaurantName: restaurant_name || '',
      reviewText: review_text.trim(),
      createdAt: new Date().toISOString(),
    };
    db.communityPosts.unshift(post);

    res.status(201).json(post);
  } catch (err) {
    console.error('Error in POST /api/community/posts:', err);
    res.status(500).json({ error: 'Failed to create post' });
  }
});

// 7. GET & POST /api/community/posts/:id/comments
app.get('/api/community/posts/:id/comments', (req, res) => {
  const { id } = req.params;
  const comments = db.postComments
    .filter((c) => c.postId === id)
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  res.json(comments);
});

app.post('/api/community/posts/:id/comments', (req, res) => {
  try {
    const { id } = req.params;
    const { user_name, comment_text } = req.body || {};
    if (!user_name || !user_name.trim() || !comment_text || !comment_text.trim()) {
      return res.status(400).json({ error: 'user_name and comment_text are required' });
    }

    const postExists = db.communityPosts.some((p) => p.id === id);
    if (!postExists) {
      return res.status(404).json({ error: 'Post not found' });
    }

    const comment = {
      id: db.postComments.length + 1,
      postId: id,
      userId: 'mock_user_123',
      userName: user_name.trim(),
      commentText: comment_text.trim(),
      createdAt: new Date().toISOString(),
    };
    db.postComments.push(comment);

    res.status(201).json(comment);
  } catch (err) {
    console.error('Error in POST /api/community/posts/:id/comments:', err);
    res.status(500).json({ error: 'Failed to create comment' });
  }
});

// 8. GET /api/community/trends
app.get('/api/community/trends', async (req, res) => {
  const lang = parseLanguage(req);
  const posts = db.communityPosts.slice(0, 50);

  if (posts.length === 0) {
    return res.json({
      summary:
        lang === 'en'
          ? 'No community reviews yet. Be the first to share your culinary experience!'
          : 'Belum ada ulasan di komunitas. Jadilah yang pertama membagikan pengalaman kulinermu!',
      tags: ['#makansini', '#kuliner', '#explore'],
    });
  }

  const ai = getGenAI();
  if (!ai) {
    return res.json({
      summary:
        lang === 'en'
          ? 'Comfort food, rich warm broths, and specialty coffee remain popular favorites in the community.'
          : 'Kuliner berkuah hangat seperti soto, mie pedas, serta kopi susu gula aren sedang menjadi favorit utama di komunitas.',
      tags: ['#SotoAnget', '#KopiSusu', '#MieGeprek'],
    });
  }

  try {
    const aggregate = posts
      .map((p, i) => `${i + 1}. Review: "${p.reviewText}" | Place: "${p.restaurantName}"`)
      .join('\n');

    const prompt = `Analisis data ulasan komunitas berikut. Hasilkan ringkasan singkat maksimal 2 kalimat mengenai tren rasa saat ini beserta 3 tags relevan. Respons HARUS menggunakan bahasa yang sesuai dengan parameter: ${lang}. Jika 'en', gunakan English. Jika 'id', gunakan Bahasa Indonesia. Kembalikan HANYA JSON: { "summary": "...", "tags": ["tag1", "tag2", "tag3"] }. Jangan sertakan markdown code fences.\n\nReviews:\n${aggregate}`;

    const resp = await callGeminiWithTimeout(ai, {
      model: GEMINI_MODEL_LADDER[0],
      contents: prompt,
    }, 6000);

    if (resp && resp.text) {
      let clean = resp.text.trim();
      clean = clean.replace(/^```(json)?/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(clean);
      return res.json({
        summary: parsed.summary || 'Tren kuliner terkini di komunitas.',
        tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 5) : ['#makansini'],
      });
    }
  } catch (err) {
    console.warn('Gemini trends analysis failed:', err.message);
  }

  res.json({
    summary:
      lang === 'en'
        ? 'Comfort food, rich warm broths, and specialty coffee remain popular favorites in the community.'
        : 'Kuliner berkuah hangat seperti soto, mie pedas, serta kopi susu gula aren sedang menjadi favorit utama di komunitas.',
    tags: ['#SotoAnget', '#KopiSusu', '#MieGeprek'],
  });
});

// ==========================================
// Google Places Photo Proxy (prevents API key exposure)
// ==========================================
const PLACE_PHOTO_NAME_REGEX = /^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/;

app.get('/api/places/photo', async (req, res) => {
  const photoName = typeof req.query.name === 'string' ? req.query.name : '';
  if (!PLACE_PHOTO_NAME_REGEX.test(photoName)) {
    return res.status(400).json({ error: 'Invalid photo resource name' });
  }
  const placesApiKey = process.env.PLACES_API_KEY;
  if (!placesApiKey) {
    return res.status(503).json({ error: 'Places API not configured' });
  }
  try {
    const upstream = await fetch(
      `https://places.googleapis.com/v1/${photoName}/media?maxHeightPx=800&maxWidthPx=800`,
      { headers: { 'X-Goog-Api-Key': placesApiKey } }
    );
    if (!upstream.ok) {
      return res.status(upstream.status).end();
    }
    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(buffer);
  } catch (err) {
    console.warn('[Photo Proxy] Upstream fetch failed:', err.message);
    return res.status(502).json({ error: 'Failed to load photo' });
  }
});

// 11. POST /api/events — PM Funnel Telemetry Ingestion
app.post('/api/events', (req, res) => {
  try {
    let payload = req.body;
    if (typeof payload === 'string') {
      try {
        payload = JSON.parse(payload);
      } catch {
        return res.status(400).json({ error: 'Invalid JSON payload' });
      }
    }
    const { valid, error, event } = validateEventPayload(payload);
    if (!valid) {
      return res.status(400).json({ error });
    }
    telemetry.recordEvent(event);
    return res.status(202).json({ status: 'recorded' });
  } catch (err) {
    console.warn('[Telemetry] Failed to record event:', err.message);
    return res.status(500).json({ error: 'Failed to record event' });
  }
});

// 12. GET /api/metrics — PM Decision Funnel & Pipeline Telemetry Rollup
app.get('/api/metrics', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  return res.json(telemetry.computeMetrics());
});

// ==========================================
// Frontend Integration (Vite Middleware / Dist)
// ==========================================
async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('sw.js') || filePath.endsWith('manifest.webmanifest')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, host: HOST },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`🍜 MakanSini server is listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal: Failed to start MakanSini server:', err);
  process.exit(1);
});
