import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  TelemetryStore,
  estimatePipelineCostUsd,
  percentile,
  validateEventPayload,
} from '../server/telemetry.js';

// 1. Payload validation
{
  assert.equal(validateEventPayload(null).valid, false);
  assert.equal(validateEventPayload({ session_id: '', type: 'swipe' }).valid, false);
  assert.equal(validateEventPayload({ session_id: 's1', type: 'unknown_event' }).valid, false);

  const ok = validateEventPayload({
    session_id: 'sess-1',
    type: 'swipe',
    action: 'dislike',
    rank: 2,
    swipe_count: 2,
    elapsed_ms: 4200,
    restaurant_id: 'r1',
    restaurant_name: 'Soto Pak Slamet',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.event.action, 'pass');
  assert.equal(ok.event.rank, 2);
}

// 2. Percentile calculation
{
  assert.equal(percentile([], 50), null);
  assert.equal(percentile([10, 20, 30, 40, 50], 50), 30);
  assert.equal(percentile([10, 20, 30, 40, 50], 95), 50);
}

// 3. Unit cost estimation
{
  assert.equal(
    estimatePipelineCostUsd({
      dataSource: 'places',
      geminiExtractUsed: true,
      geminiRerankUsed: true,
    }),
    0.0324
  );
  assert.equal(
    estimatePipelineCostUsd({
      dataSource: 'mock',
      geminiExtractUsed: false,
      geminiRerankUsed: false,
    }),
    0
  );
}

// 4. End-to-end funnel + pipeline rollup + JSONL persistence reload
{
  const tmpLog = path.join(os.tmpdir(), `makansini-telemetry-test-${Date.now()}.jsonl`);
  try {
    const store = new TelemetryStore({ logPath: tmpLog });

    // Session A: converts on rank 1 after 3 swipes in 12s
    store.recordEvent({ kind: 'event', session_id: 'sA', type: 'craving_submit', timestamp: '2026-12-25T03:00:00.000Z', mode: 'solo' });
    store.recordEvent({ kind: 'event', session_id: 'sA', type: 'swipe', action: 'like', rank: 1, swipe_count: 1, timestamp: '2026-12-25T03:00:04.000Z', mode: 'solo' });
    store.recordEvent({ kind: 'event', session_id: 'sA', type: 'swipe', action: 'pass', rank: 2, swipe_count: 2, timestamp: '2026-12-25T03:00:07.000Z', mode: 'solo' });
    store.recordEvent({ kind: 'event', session_id: 'sA', type: 'swipe', action: 'like', rank: 5, swipe_count: 3, timestamp: '2026-12-25T03:00:10.000Z', mode: 'solo' });
    store.recordEvent({ kind: 'event', session_id: 'sA', type: 'maps_click', rank: 1, swipe_count: 3, elapsed_ms: 12000, source: 'verdict', timestamp: '2026-12-25T03:00:12.000Z', mode: 'solo' });

    // Session B: hits desperation trigger, no maps click
    store.recordEvent({ kind: 'event', session_id: 'sB', type: 'craving_submit', timestamp: '2026-12-25T03:01:00.000Z', mode: 'solo' });
    store.recordEvent({ kind: 'event', session_id: 'sB', type: 'desperation_trigger', swipe_count: 8, elapsed_ms: 25000, timestamp: '2026-12-25T03:01:25.000Z', mode: 'solo' });

    // Pipeline runs: 1 live Places + Gemini, 1 mock fallback (missing_api_key)
    store.recordPipelineRun({
      session_id: 'sA',
      mode: 'solo',
      extract_ms: 300,
      places_ms: 450,
      rerank_ms: 600,
      total_ms: 1350,
      gemini_extract_fallback: false,
      gemini_rerank_fallback: false,
      data_source: 'places',
      places_fallback_reason: null,
      zero_result: false,
      candidate_count: 12,
      returned_count: 10,
      est_cost_usd: 0.0324,
    });
    store.recordPipelineRun({
      session_id: 'sB',
      mode: 'solo',
      extract_ms: 5,
      places_ms: 2,
      rerank_ms: 3,
      total_ms: 10,
      gemini_extract_fallback: true,
      gemini_rerank_fallback: true,
      data_source: 'mock',
      places_fallback_reason: 'missing_api_key',
      zero_result: false,
      candidate_count: 8,
      returned_count: 8,
      est_cost_usd: 0,
    });

    // Reload from disk to verify persistence
    const reloaded = new TelemetryStore({ logPath: tmpLog });
    const m = reloaded.computeMetrics();

    assert.equal(m.north_star.sessions_started, 2);
    assert.equal(m.north_star.sessions_converted, 1);
    assert.equal(m.north_star.decision_conversion_rate_pct, 50);

    assert.equal(m.speed_and_friction.median_time_to_decision_sec, 12);
    assert.equal(m.speed_and_friction.median_swipes_to_decision, 3);

    // 1 of 2 likes was in top 3 => 50%
    assert.equal(m.ranking_quality.top3_like_rate_pct, 50);
    // Single maps_click at rank 1 => MRR 1.0
    assert.equal(m.ranking_quality.mrr_clicked, 1);
    assert.equal(m.ranking_quality.desperation_trigger_rate_pct, 50);
    assert.equal(m.ranking_quality.gemini_fallback_rate_pct, 50);
    assert.equal(m.ranking_quality.data_source_breakdown.places, 1);
    assert.equal(m.ranking_quality.data_source_breakdown.mock, 1);
    assert.equal(m.ranking_quality.data_source_breakdown.fallback_reasons.missing_api_key, 1);

    assert.equal(m.cost_and_latency.est_cost_per_decision_usd, 0.0324);
    assert.equal(m.cost_and_latency.pipeline_latency_ms.total.p95, 1350);
  } finally {
    if (fs.existsSync(tmpLog)) fs.unlinkSync(tmpLog);
  }
}

console.log('ALL TELEMETRY CHECKS PASSED');
