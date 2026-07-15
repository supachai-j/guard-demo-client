import { useEffect, useRef, useState, useCallback } from 'react';
import { apiService } from '../../services/api';
import { LiveState } from './pipeline';

// One audit row as broadcast by GET /api/audit/stream (backend _row_to_dict).
export interface FlowEvent {
  id?: number;
  created_at?: string;
  user_message?: string;
  llm_provider?: string;
  llm_model?: string;
  guardrail_provider?: string;
  guardrail_flagged?: boolean;
  blocked?: boolean;
  latency_ms?: number;
  guardrail_breakdown?: Array<{ detector_type?: string; detected?: boolean }>;
}

export interface FlowStats {
  total: number;
  blocked: number;
  flagged: number;
  avgLatency: number;
}

// Live traffic feed for the data-plane view: seeds aggregate stats from the
// audit log, then subscribes to the SSE stream so every request animates the
// diagram and updates the counters in real time.
export function useLiveFlow() {
  const [live, setLive] = useState<LiveState | null>(null);
  const [feed, setFeed] = useState<FlowEvent[]>([]);
  const [stats, setStats] = useState<FlowStats>({ total: 0, blocked: 0, flagged: 0, avgLatency: 0 });
  const [connected, setConnected] = useState(false);
  const latSum = useRef(0);
  const latN = useRef(0);
  const clearTimer = useRef<ReturnType<typeof setTimeout>>();

  // Seed from history so the tiles aren't zero on first paint.
  useEffect(() => {
    let cancelled = false;
    apiService
      .getAuditLog({ limit: 200 })
      .then(({ entries }) => {
        if (cancelled || !entries) return;
        let blocked = 0, flagged = 0, s = 0, n = 0;
        for (const e of entries) {
          if (e.blocked) blocked++;
          if (e.guardrail_flagged) flagged++;
          if (typeof e.latency_ms === 'number') { s += e.latency_ms; n++; }
        }
        latSum.current = s;
        latN.current = n;
        setStats({ total: entries.length, blocked, flagged, avgLatency: n ? Math.round(s / n) : 0 });
        setFeed(entries.filter((e: FlowEvent) => e.guardrail_flagged || e.blocked).slice(0, 20));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const ingest = useCallback((e: FlowEvent) => {
    setStats((st) => {
      if (typeof e.latency_ms === 'number') { latSum.current += e.latency_ms; latN.current += 1; }
      return {
        total: st.total + 1,
        blocked: st.blocked + (e.blocked ? 1 : 0),
        flagged: st.flagged + (e.guardrail_flagged ? 1 : 0),
        avgLatency: latN.current ? Math.round(latSum.current / latN.current) : st.avgLatency,
      };
    });
    if (e.guardrail_flagged || e.blocked) setFeed((f) => [e, ...f].slice(0, 20));
    setLive({
      flagged: !!e.guardrail_flagged,
      blocked: !!e.blocked,
      latencyMs: e.latency_ms,
      llmModel: e.llm_model,
      llmProvider: e.llm_provider,
      guardrailProvider: e.guardrail_provider,
    });
    clearTimeout(clearTimer.current);
    clearTimer.current = setTimeout(() => setLive(null), 2600);
  }, []);

  // Immediate in-flight pulse (before the audit row lands) for click-to-fire.
  const pulse = useCallback(() => {
    setLive((cur) => cur ?? {});
    clearTimeout(clearTimer.current);
    clearTimer.current = setTimeout(() => setLive(null), 4000);
  }, []);

  useEffect(() => {
    let token = '';
    try { token = localStorage.getItem('admin_token') || ''; } catch { /* blocked */ }
    const es = new EventSource(`/api/audit/stream?flagged_only=false&token=${encodeURIComponent(token)}`);
    es.addEventListener('hello', () => setConnected(true));
    es.addEventListener('audit', (ev) => {
      try { ingest(JSON.parse((ev as MessageEvent).data)); } catch { /* ignore */ }
    });
    es.onerror = () => setConnected(false);
    return () => es.close();
  }, [ingest]);

  return { live, feed, stats, connected, pulse };
}
