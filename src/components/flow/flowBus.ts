import { LiveState } from './pipeline';

// A tiny module-level pub/sub so the customer-facing Demo diagram can animate
// off the visitor's own on-page activity (Compare, Chat) WITHOUT the admin
// audit SSE stream — that endpoint requires a JWT and must stay authenticated.
// Publishers (ChatWidget, CompareDialog) emit a LiveState; the read-only
// DemoDataPlane subscribes and pulses. Empty {} = an in-flight pulse.

type Listener = (signal: LiveState) => void;

const listeners = new Set<Listener>();

export const flowBus = {
  emit(signal: LiveState): void {
    listeners.forEach((l) => {
      try { l(signal); } catch { /* a bad listener must not break the rest */ }
    });
  },
  subscribe(l: Listener): () => void {
    listeners.add(l);
    return () => { listeners.delete(l); };
  },
};

// Derive the diagram signal from a guardrail result object ({ flagged: bool }).
// In this app the WITH-guardrail side blocks exactly when the guardrail flags,
// so flagged drives both the flagged and blocked visuals.
export function signalFromLakera(lakera: unknown): LiveState {
  const flagged = !!(lakera && typeof lakera === 'object' && (lakera as { flagged?: boolean }).flagged);
  return { flagged, blocked: flagged };
}
