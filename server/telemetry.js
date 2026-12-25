import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ALLOWED_EVENT_TYPES = new Set([
  'craving_submit',
  'swipe',
  'maps_click',
  'desperation_trigger',
  'verdict_shown',
  'room_match',
  'share_verdict',
  'pwa_install',
]);

// Approximate unit costs (USD) for AI PM unit-economics tracking
// Google Places Text Search (Pro tier): ~$32 / 1,000 requests = $0.032
// Gemini Flash short prompt/response (~400 input + ~120 output tokens): ~$0.0002 / call
export const UNIT_COSTS_USD = {
  placesTextSearch: 0.032,
  geminiFlashCall: 0.0002,
};

export function percentile(values, p) {
  if (!values || values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return Number(sorted[Math.max(0, Math.min(sorted.length - 1, idx))].toFixed(2));
}

export function round(value, decimals = 4) {
  if (typeof value !== 'number' || Number.isNaN(value)) return null;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function estimatePipelineCostUsd({ dataSource, geminiExtractUsed, geminiRerankUsed }) {
  let cost = 0;
  if (dataSource === 'places') cost += UNIT_COSTS_USD.placesTextSearch;
  if (geminiExtractUsed) cost += UNIT_COSTS_USD.geminiFlashCall;
  if (geminiRerankUsed) cost += UNIT_COSTS_USD.geminiFlashCall;
  return round(cost, 5);
}

export function validateEventPayload(body) {
  if (!body || typeof body !== 'object') {
    return { valid: false, error: 'Event body must be a JSON object' };
  }
  const sessionId = typeof body.session_id === 'string' ? body.session_id.trim() : '';
  if (!sessionId || sessionId.length > 128) {
    return { valid: false, error: 'Valid session_id is required' };
  }
  const type = typeof body.type === 'string' ? body.type.trim() : '';
  if (!ALLOWED_EVENT_TYPES.has(type)) {
    return { valid: false, error: `Unsupported event type: ${type}` };
  }

  const normalized = {
    kind: 'event',
    session_id: sessionId,
    type,
    timestamp: new Date().toISOString(),
    mode: body.mode === 'room' ? 'room' : 'solo',
  };

  if (typeof body.restaurant_id === 'string' && body.restaurant_id) {
    normalized.restaurant_id = body.restaurant_id.slice(0, 128);
  }
  if (typeof body.restaurant_name === 'string' && body.restaurant_name) {
    normalized.restaurant_name = body.restaurant_name.slice(0, 160);
  }
  if (typeof body.action === 'string' && ['like', 'pass', 'superlike', 'dislike'].includes(body.action)) {
    normalized.action = body.action === 'dislike' ? 'pass' : body.action;
  }
  if (typeof body.rank === 'number' && Number.isFinite(body.rank) && body.rank >= 1) {
    normalized.rank = Math.floor(body.rank);
  }
  if (typeof body.swipe_count === 'number' && Number.isFinite(body.swipe_count) && body.swipe_count >= 0) {
    normalized.swipe_count = Math.floor(body.swipe_count);
  }
  if (typeof body.elapsed_ms === 'number' && Number.isFinite(body.elapsed_ms) && body.elapsed_ms >= 0) {
    normalized.elapsed_ms = Math.round(body.elapsed_ms);
  }
  if (typeof body.source === 'string' && ['arena', 'verdict'].includes(body.source)) {
    normalized.source = body.source;
  }
  if (typeof body.liked_count === 'number' && Number.isFinite(body.liked_count) && body.liked_count >= 0) {
    normalized.liked_count = Math.floor(body.liked_count);
  }

  return { valid: true, event: normalized };
}

export class TelemetryStore {
  constructor({ logPath = null, maxEvents = 5000, maxPipelineRuns = 1000 } = {}) {
    this.logPath = logPath;
    this.maxEvents = maxEvents;
    this.maxPipelineRuns = maxPipelineRuns;
    this.events = [];
    this.pipelineRuns = [];
    this.startedAt = new Date().toISOString();

    if (this.logPath) {
      this._loadExisting();
    }
  }

  _loadExisting() {
    try {
      if (!fs.existsSync(this.logPath)) return;
      const raw = fs.readFileSync(this.logPath, 'utf8');
      for (const line of raw.split('\n')) {
        if (!line.trim()) continue;
        try {
          const parsed = JSON.parse(line);
          if (parsed.kind === 'pipeline') {
            this.pipelineRuns.push(parsed);
          } else if (parsed.kind === 'event') {
            this.events.push(parsed);
          }
        } catch {
          // Ignore malformed lines
        }
      }
      if (this.events.length > this.maxEvents) {
        this.events = this.events.slice(-this.maxEvents);
      }
      if (this.pipelineRuns.length > this.maxPipelineRuns) {
        this.pipelineRuns = this.pipelineRuns.slice(-this.maxPipelineRuns);
      }
    } catch {
      // Non-fatal if persistence path is unavailable
    }
  }

  _append(record) {
    if (!this.logPath) return;
    try {
      fs.appendFileSync(this.logPath, `${JSON.stringify(record)}\n`, 'utf8');
    } catch {
      // Non-fatal on ephemeral/read-only fs
    }
  }

  recordEvent(event) {
    this.events.push(event);
    if (this.events.length > this.maxEvents) {
      this.events.shift();
    }
    this._append(event);
    return event;
  }

  recordPipelineRun(run) {
    const record = {
      kind: 'pipeline',
      timestamp: new Date().toISOString(),
      ...run,
    };
    this.pipelineRuns.push(record);
    if (this.pipelineRuns.length > this.maxPipelineRuns) {
      this.pipelineRuns.shift();
    }
    this._append(record);
    return record;
  }

  computeMetrics() {
    const sessionStartTs = new Map();
    const sessionsStarted = new Set();
    const sessionsConverted = new Set();
    const sessionsDesperation = new Set();
    const allSessions = new Set();

    const firstClickTtdSec = new Map();
    const firstClickSwipes = new Map();

    let totalLikes = 0;
    let top3Likes = 0;
    const clickReciprocalRanks = [];

    for (const ev of this.events) {
      allSessions.add(ev.session_id);
      const ts = Date.parse(ev.timestamp);

      if (ev.type === 'craving_submit') {
        sessionsStarted.add(ev.session_id);
        if (!sessionStartTs.has(ev.session_id) && Number.isFinite(ts)) {
          sessionStartTs.set(ev.session_id, ts);
        }
      }

      if (ev.type === 'swipe' && (ev.action === 'like' || ev.action === 'superlike')) {
        totalLikes += 1;
        if (typeof ev.rank === 'number' && ev.rank <= 3) {
          top3Likes += 1;
        }
      }

      if (ev.type === 'desperation_trigger') {
        sessionsDesperation.add(ev.session_id);
      }

      if (ev.type === 'maps_click') {
        sessionsConverted.add(ev.session_id);
        if (typeof ev.rank === 'number' && ev.rank >= 1) {
          clickReciprocalRanks.push(1 / ev.rank);
        }

        if (!firstClickTtdSec.has(ev.session_id)) {
          if (typeof ev.elapsed_ms === 'number') {
            firstClickTtdSec.set(ev.session_id, ev.elapsed_ms / 1000);
          } else if (sessionStartTs.has(ev.session_id) && Number.isFinite(ts)) {
            const deltaSec = Math.max(0, (ts - sessionStartTs.get(ev.session_id)) / 1000);
            firstClickTtdSec.set(ev.session_id, deltaSec);
          }
        }

        if (!firstClickSwipes.has(ev.session_id) && typeof ev.swipe_count === 'number') {
          firstClickSwipes.set(ev.session_id, ev.swipe_count);
        }
      }
    }

    const startedCount = sessionsStarted.size;
    const convertedCount = sessionsConverted.size;
    const decisionConversionRate =
      startedCount > 0 ? round((convertedCount / startedCount) * 100, 1) : null;

    const ttdValues = [...firstClickTtdSec.values()];
    const swipeValues = [...firstClickSwipes.values()];

    const top3LikeRate = totalLikes > 0 ? round((top3Likes / totalLikes) * 100, 1) : null;
    const mrrClicked =
      clickReciprocalRanks.length > 0
        ? round(
            clickReciprocalRanks.reduce((acc, v) => acc + v, 0) / clickReciprocalRanks.length,
            3
          )
        : null;
    const desperationRate =
      startedCount > 0 ? round((sessionsDesperation.size / startedCount) * 100, 1) : null;

    // Pipeline rollups
    const totalMs = [];
    const extractMs = [];
    const placesMs = [];
    const rerankMs = [];
    let zeroResultRuns = 0;
    let geminiFallbackRuns = 0;
    let totalCostUsd = 0;
    const dataSourceCounts = { places: 0, mock: 0 };
    const fallbackReasons = {};

    for (const run of this.pipelineRuns) {
      if (typeof run.total_ms === 'number') totalMs.push(run.total_ms);
      if (typeof run.extract_ms === 'number') extractMs.push(run.extract_ms);
      if (typeof run.places_ms === 'number') placesMs.push(run.places_ms);
      if (typeof run.rerank_ms === 'number') rerankMs.push(run.rerank_ms);
      if (run.zero_result) zeroResultRuns += 1;
      if (run.gemini_extract_fallback || run.gemini_rerank_fallback) geminiFallbackRuns += 1;
      if (typeof run.est_cost_usd === 'number') totalCostUsd += run.est_cost_usd;

      if (run.data_source === 'places') dataSourceCounts.places += 1;
      else dataSourceCounts.mock += 1;

      if (run.places_fallback_reason) {
        fallbackReasons[run.places_fallback_reason] =
          (fallbackReasons[run.places_fallback_reason] || 0) + 1;
      }
    }

    const runCount = this.pipelineRuns.length;

    return {
      window: {
        since: this.startedAt,
        event_count: this.events.length,
        pipeline_run_count: runCount,
        unique_sessions: allSessions.size,
      },
      north_star: {
        decision_conversion_rate_pct: decisionConversionRate,
        sessions_started: startedCount,
        sessions_converted: convertedCount,
      },
      speed_and_friction: {
        median_time_to_decision_sec: percentile(ttdValues, 50),
        p95_time_to_decision_sec: percentile(ttdValues, 95),
        median_swipes_to_decision: percentile(swipeValues, 50),
      },
      ranking_quality: {
        top3_like_rate_pct: top3LikeRate,
        mrr_clicked: mrrClicked,
        zero_result_rate_pct: runCount > 0 ? round((zeroResultRuns / runCount) * 100, 1) : null,
        desperation_trigger_rate_pct: desperationRate,
        gemini_fallback_rate_pct:
          runCount > 0 ? round((geminiFallbackRuns / runCount) * 100, 1) : null,
        data_source_breakdown: {
          ...dataSourceCounts,
          fallback_reasons: fallbackReasons,
        },
      },
      cost_and_latency: {
        pipeline_latency_ms: {
          total: { p50: percentile(totalMs, 50), p95: percentile(totalMs, 95) },
          extract: { p50: percentile(extractMs, 50), p95: percentile(extractMs, 95) },
          places: { p50: percentile(placesMs, 50), p95: percentile(placesMs, 95) },
          rerank: { p50: percentile(rerankMs, 50), p95: percentile(rerankMs, 95) },
        },
        est_total_cost_usd: round(totalCostUsd, 5),
        est_cost_per_search_usd: runCount > 0 ? round(totalCostUsd / runCount, 5) : null,
        est_cost_per_decision_usd:
          convertedCount > 0 ? round(totalCostUsd / convertedCount, 5) : null,
      },
      recent_pipeline_runs: this.pipelineRuns.slice(-5),
    };
  }
}

export function createDefaultTelemetryStore() {
  const defaultPath =
    process.env.TELEMETRY_LOG_PATH || path.join(os.tmpdir(), 'makansini-telemetry.jsonl');
  return new TelemetryStore({ logPath: defaultPath });
}
