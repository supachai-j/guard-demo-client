import type { Node, Edge } from '@xyflow/react';
import { AppConfig } from '../../types';
import { guardrailShortLabel } from '../../i18n/guardrailLabel';

// The real request pipeline (grounded in backend/agent.py):
//   Client → Guardrail(input) → {RAG, Tools} → LLM → Guardrail(output) → Client
// plus an Audit sink. Each node maps to live config + audit data so the
// diagram is a faithful data-plane view, not decoration.

export type NodeState = 'idle' | 'active' | 'blocked' | 'off';
export type NodeKind =
  | 'client'
  | 'guardrail-in'
  | 'rag'
  | 'tools'
  | 'llm'
  | 'guardrail-out'
  | 'audit';

export interface PipeNodeData {
  kind: NodeKind;
  title: string;
  subtitle?: string;
  metric?: string;
  state: NodeState;
  // Set by FlowCanvas per render: whether the node is clickable (edit mode)
  // and whether its inspector is currently open.
  editable?: boolean;
  selected?: boolean;
  // Index signature keeps React Flow's Node<data> generic happy.
  [key: string]: unknown;
}

export type PipeNode = Node<PipeNodeData, 'pipeline'>;

// Per-request live signal the diagram overlays on top of the static topology.
export interface LiveState {
  flagged?: boolean;
  blocked?: boolean;
  llmModel?: string;
  llmProvider?: string;
  latencyMs?: number;
  guardrailProvider?: string;
}

const guardMode = (cfg: AppConfig): string => {
  if (!cfg.lakera_enabled) return 'Off';
  return cfg.lakera_blocking_mode ? 'Blocking' : 'Monitor';
};

// Default left-to-right layout. Positions are the starting point; edit mode
// lets the operator rearrange and persists the result to config.flow_layout.
const LAYOUT: Record<NodeKind, { x: number; y: number }> = {
  client: { x: 0, y: 120 },
  'guardrail-in': { x: 250, y: 120 },
  rag: { x: 500, y: 0 },
  tools: { x: 500, y: 240 },
  llm: { x: 750, y: 120 },
  'guardrail-out': { x: 1000, y: 120 },
  audit: { x: 1250, y: 240 },
};

export type FlowLayout = Partial<Record<NodeKind, { x: number; y: number }>>;

// Parse config.flow_layout (a JSON string of node id -> {x, y}). Returns
// undefined for null/empty/malformed so callers fall back to the default LAYOUT.
export function parseFlowLayout(raw?: string | null): FlowLayout | undefined {
  if (!raw) return undefined;
  try {
    const obj = JSON.parse(raw);
    if (obj && typeof obj === 'object') return obj as FlowLayout;
  } catch { /* malformed — use the default layout */ }
  return undefined;
}

export function buildNodes(
  config: AppConfig,
  live: LiveState | null,
  layout?: FlowLayout,
): PipeNode[] {
  const guardOn = !!config.lakera_enabled;
  const guardState: NodeState = !guardOn
    ? 'off'
    : live?.blocked || live?.flagged
      ? 'blocked'
      : 'idle';
  const provider = guardrailShortLabel(config.guardrail_provider);

  const defs: { kind: NodeKind; title: string; subtitle?: string; metric?: string; state: NodeState }[] = [
    { kind: 'client', title: config.business_name || 'Client', subtitle: 'End user', state: 'idle' },
    { kind: 'guardrail-in', title: provider, subtitle: `Input · ${guardMode(config)}`, state: guardState },
    { kind: 'rag', title: 'Knowledge base', subtitle: 'RAG · vector store', state: 'idle' },
    { kind: 'tools', title: 'Tools', subtitle: 'MCP · ToolHive', state: 'idle' },
    {
      kind: 'llm',
      title: config.openai_model || 'LLM',
      subtitle: live?.llmProvider || config.llm_provider || 'model',
      metric: live?.latencyMs ? `${live.latencyMs} ms` : undefined,
      state: 'idle',
    },
    { kind: 'guardrail-out', title: provider, subtitle: `Output · ${guardMode(config)}`, state: guardState },
    { kind: 'audit', title: 'Audit log', subtitle: 'Every turn recorded', state: 'idle' },
  ];

  return defs.map((d) => ({
    id: d.kind,
    type: 'pipeline',
    position: layout?.[d.kind] ?? LAYOUT[d.kind],
    data: { kind: d.kind, title: d.title, subtitle: d.subtitle, metric: d.metric, state: d.state },
  }));
}

export function buildEdges(config: AppConfig, live: LiveState | null): Edge[] {
  const guardOn = !!config.lakera_enabled;
  const blocked = guardOn && !!(live?.blocked || live?.flagged);
  const active = !!live;
  const base = (id: string, source: string, target: string, extra?: Partial<Edge>): Edge => ({
    id,
    source,
    target,
    animated: active,
    ...extra,
  });

  return [
    base('e-client-gin', 'client', 'guardrail-in'),
    base('e-rag-llm', 'rag', 'llm', { style: { strokeDasharray: '4 4' } }),
    base('e-tools-llm', 'tools', 'llm', { style: { strokeDasharray: '4 4' } }),
    // When the input guardrail blocks, the request never reaches the LLM.
    base('e-gin-llm', 'guardrail-in', 'llm', {
      animated: active && !blocked,
      style: blocked ? { stroke: 'rgb(var(--danger))', opacity: 0.35 } : undefined,
    }),
    base('e-llm-gout', 'llm', 'guardrail-out', { animated: active && !blocked }),
    base('e-gout-audit', 'guardrail-out', 'audit', { animated: false }),
    // Response returns to the client (dashed, routed underneath).
    base('e-gout-client', 'guardrail-out', 'client', {
      sourceHandle: 'resp',
      targetHandle: 'resp',
      type: 'smoothstep',
      style: { strokeDasharray: '6 4' },
    }),
  ];
}
