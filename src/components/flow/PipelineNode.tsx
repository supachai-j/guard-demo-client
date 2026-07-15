import React from 'react';
import { Handle, Position, NodeProps } from '@xyflow/react';
import { Monitor, ShieldCheck, Database, Wrench, Bot, ScrollText, LucideIcon } from 'lucide-react';
import type { PipeNode, NodeKind, NodeState } from './pipeline';

const ICONS: Record<NodeKind, LucideIcon> = {
  client: Monitor,
  'guardrail-in': ShieldCheck,
  rag: Database,
  tools: Wrench,
  llm: Bot,
  'guardrail-out': ShieldCheck,
  audit: ScrollText,
};

// State → visual treatment. Semantic tokens keep it on-brand in light + dark.
const STATE: Record<NodeState, { ring: string; icon: string; dot: string; dotLabel?: string }> = {
  idle: { ring: 'border-line', icon: 'text-ink-muted', dot: '' },
  active: { ring: 'border-primary-500 ring-2 ring-primary-500/30', icon: 'text-primary-600', dot: 'bg-primary-500', dotLabel: 'active' },
  blocked: { ring: 'border-danger ring-2 ring-danger/30', icon: 'text-danger', dot: 'bg-danger', dotLabel: 'blocked' },
  off: { ring: 'border-dashed border-line-strong opacity-70', icon: 'text-ink-subtle', dot: '', dotLabel: 'off' },
};

export const PipelineNode: React.FC<NodeProps<PipeNode>> = ({ data }) => {
  const Icon = ICONS[data.kind];
  const s = STATE[data.state];
  const isGuard = data.kind === 'guardrail-in' || data.kind === 'guardrail-out';

  return (
    <div
      className={`w-[190px] rounded-card border-2 bg-surface px-3.5 py-3 shadow-sm transition-all ${s.ring} ${
        data.state === 'blocked' ? 'bg-danger-bg/50' : ''
      } ${data.editable ? 'cursor-pointer hover:shadow-pop' : ''} ${
        data.selected ? 'ring-2 ring-primary-500 ring-offset-2 ring-offset-canvas' : ''
      }`}
    >
      {/* Edge handles — left target / right source, plus a bottom pair for the
          response-return loop back to the client. */}
      <Handle type="target" position={Position.Left} className="!h-2 !w-2 !border-line !bg-elevated" />
      <Handle type="source" position={Position.Right} className="!h-2 !w-2 !border-line !bg-elevated" />
      <Handle id="resp" type="source" position={Position.Bottom} className="!h-2 !w-2 !border-line !bg-elevated" />
      <Handle id="resp" type="target" position={Position.Bottom} className="!h-2 !w-2 !border-line !bg-elevated" />

      <div className="flex items-start gap-2.5">
        <div className={`mt-0.5 shrink-0 ${s.icon}`}>
          <Icon className="h-5 w-5" strokeWidth={1.75} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-sm font-semibold leading-tight text-ink">{data.title}</p>
            {s.dot && <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${s.dot}`} title={s.dotLabel} />}
          </div>
          {data.subtitle && (
            <p className="mt-0.5 truncate text-xs text-ink-muted">{data.subtitle}</p>
          )}
          {data.metric && (
            <p className="mt-1 font-mono text-[11px] text-ink-subtle">{data.metric}</p>
          )}
        </div>
      </div>

      {isGuard && data.state === 'blocked' && (
        <div className="mt-2 rounded bg-danger px-1.5 py-0.5 text-center text-[10px] font-bold uppercase tracking-wide text-white">
          Blocked
        </div>
      )}
    </div>
  );
};
