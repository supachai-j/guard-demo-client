import React, { useEffect, useRef, useState } from 'react';
import {
  X, Monitor, ShieldCheck, Database, Wrench, Bot, ScrollText,
  ArrowUpRight, Loader2, LucideIcon,
} from 'lucide-react';
import { AppConfig, AppConfigUpdate } from '../../types';
import { useUI } from '../../i18n/UIContext';
import { guardrailShortLabel } from '../../i18n/guardrailLabel';
import { NodeKind } from './pipeline';

const ICONS: Record<NodeKind, LucideIcon> = {
  client: Monitor,
  'guardrail-in': ShieldCheck,
  rag: Database,
  tools: Wrench,
  llm: Bot,
  'guardrail-out': ShieldCheck,
  audit: ScrollText,
};

interface Props {
  node: NodeKind | null;
  config: AppConfig;
  onConfigUpdate: (u: Partial<AppConfigUpdate>) => Promise<void>;
  onNavigate: (tab: string) => void;
  onClose: () => void;
}

// A right-side inspector for one pipeline node. Its controls write the real
// AppConfig via onConfigUpdate, so a change here re-derives the diagram (and the
// running agent) immediately — "configure the data plane on the fly".
const NodeConfigDrawer: React.FC<Props> = ({ node, config, onConfigUpdate, onNavigate, onClose }) => {
  const { t } = useUI();
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Enter transition: mount at translate-x-full, slide in on the next frame.
  // Move keyboard focus into the drawer so Tab/Escape work from the start.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setShown(!!node);
      if (node) closeRef.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [node]);

  // Close on Escape while open.
  useEffect(() => {
    if (!node) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [node, onClose]);

  if (!node) return null;

  const patch = async (u: Partial<AppConfigUpdate>) => {
    if (busy) return;
    setBusy(true);
    try { await onConfigUpdate(u); } finally { setBusy(false); }
  };

  const go = (tab: string) => { onNavigate(tab); onClose(); };

  const Icon = ICONS[node];
  const isGuard = node === 'guardrail-in' || node === 'guardrail-out';
  const guardOn = !!config.lakera_enabled;
  const provider = guardrailShortLabel(config.guardrail_provider);

  const heading =
    isGuard ? provider
    : node === 'client' ? (config.business_name || 'Client')
    : node === 'rag' ? 'Knowledge base'
    : node === 'tools' ? 'Tools'
    : node === 'llm' ? (config.openai_model || 'LLM')
    : 'Audit log';

  const subtitle =
    isGuard ? (node === 'guardrail-in' ? 'Input guardrail' : 'Output guardrail')
    : node === 'client' ? 'End user'
    : node === 'rag' ? 'RAG · vector store'
    : node === 'tools' ? 'MCP · ToolHive'
    : node === 'llm' ? (config.llm_provider || 'model')
    : 'Every turn recorded';

  return (
    <>
      <div
        className={`fixed inset-0 z-40 bg-black/30 transition-opacity duration-200 ${shown ? 'opacity-100' : 'opacity-0'}`}
        onClick={onClose}
        aria-hidden
      />
      <aside
        role="dialog"
        aria-label={heading}
        className={`fixed right-0 top-0 z-50 flex h-full w-[380px] max-w-[92vw] flex-col border-l border-line bg-surface shadow-pop transition-transform duration-200 ease-out-quint ${
          shown ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Header */}
        <div className="flex items-start gap-3 border-b border-line px-5 py-4">
          <div className={`mt-0.5 shrink-0 ${isGuard && guardOn ? 'text-success' : 'text-ink-muted'}`}>
            <Icon className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-base font-semibold text-ink">{heading}</h3>
            <p className="truncate text-xs text-ink-muted">{subtitle}</p>
          </div>
          <button
            ref={closeRef}
            onClick={onClose}
            className="shrink-0 rounded-md p-1 text-ink-subtle hover:bg-elevated hover:text-ink"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {isGuard && (
            <>
              <label className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-ink">{t('nodeCfgGuardEnabled')}</span>
                  <span className="mt-0.5 block text-xs text-ink-muted">{t('nodeCfgGuardEnabledHint')}</span>
                </span>
                <Switch checked={guardOn} disabled={busy} onChange={() => patch({ lakera_enabled: !guardOn })} />
              </label>

              <div className={guardOn ? '' : 'pointer-events-none opacity-40'}>
                <span className="mb-1.5 block text-sm font-medium text-ink">{t('nodeCfgMode')}</span>
                <div className="inline-flex rounded-lg border border-line bg-canvas p-0.5">
                  <Segment
                    active={!config.lakera_blocking_mode}
                    disabled={busy || !guardOn}
                    onClick={() => patch({ lakera_blocking_mode: false })}
                    label={t('nodeCfgMonitor')}
                  />
                  <Segment
                    active={!!config.lakera_blocking_mode}
                    disabled={busy || !guardOn}
                    danger
                    onClick={() => patch({ lakera_blocking_mode: true })}
                    label={t('nodeCfgBlocking')}
                  />
                </div>
                <p className="mt-1.5 text-xs text-ink-muted">{t('nodeCfgBlockingHint')}</p>
              </div>

              <Field label={t('nodeCfgProvider')}>
                <span className="inline-flex items-center rounded-full border border-line bg-elevated px-2.5 py-1 text-sm font-medium text-ink">
                  {provider}
                </span>
              </Field>
              <ManageLink label={t('nodeCfgManageProviders')} onClick={() => go('providers')} />
              <ManageLink label={t('nodeCfgManageSecurity')} onClick={() => go('security')} />
            </>
          )}

          {node === 'llm' && (
            <>
              <Field label={t('nodeCfgModel')}>
                <span className="font-mono text-sm text-ink">{config.openai_model || '—'}</span>
              </Field>
              <Field label={t('nodeCfgProviderLabel')}>
                <span className="text-sm text-ink">{config.llm_provider || '—'}</span>
              </Field>
              <p className="text-xs text-ink-muted">{t('nodeCfgLlmDesc')}</p>
              <ManageLink label={t('nodeCfgManageLlm')} onClick={() => go('llm')} />
            </>
          )}

          {node === 'rag' && (
            <>
              <label className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-ink">{t('nodeCfgRagScan')}</span>
                  <span className="mt-0.5 block text-xs text-ink-muted">{t('nodeCfgRagScanHint')}</span>
                </span>
                <Switch
                  checked={!!config.rag_content_scanning}
                  disabled={busy || !guardOn}
                  onChange={() => patch({ rag_content_scanning: !config.rag_content_scanning })}
                />
              </label>
              <ManageLink label={t('nodeCfgManageRag')} onClick={() => go('rag')} />
            </>
          )}

          {node === 'tools' && (
            <>
              <p className="text-sm text-ink-muted">{t('nodeCfgToolsDesc')}</p>
              <ManageLink label={t('nodeCfgManageTools')} onClick={() => go('tools')} />
            </>
          )}

          {node === 'client' && (
            <>
              <p className="text-sm text-ink-muted">{t('nodeCfgClientDesc')}</p>
              <ManageLink label={t('nodeCfgManageBranding')} onClick={() => go('branding')} />
            </>
          )}

          {node === 'audit' && (
            <>
              <p className="text-sm text-ink-muted">{t('nodeCfgAuditDesc')}</p>
              <ManageLink label={t('nodeCfgManageAudit')} onClick={() => go('threat-lab')} />
            </>
          )}
        </div>

        {busy && (
          <div className="flex items-center gap-2 border-t border-line px-5 py-3 text-xs text-ink-muted">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving…
          </div>
        )}
      </aside>
    </>
  );
};

const Switch: React.FC<{ checked: boolean; disabled?: boolean; onChange: () => void }> = ({ checked, disabled, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={onChange}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
      checked ? 'bg-success' : 'bg-line-strong'
    }`}
  >
    <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : 'translate-x-0.5'}`} />
  </button>
);

const Segment: React.FC<{ active: boolean; disabled?: boolean; danger?: boolean; onClick: () => void; label: string }> = ({
  active, disabled, danger, onClick, label,
}) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed ${
      active
        ? danger
          ? 'bg-danger text-white shadow-sm'
          : 'bg-surface text-ink shadow-sm'
        : 'text-ink-muted hover:text-ink'
    }`}
  >
    {label}
  </button>
);

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <span className="mb-1.5 block text-sm font-medium text-ink">{label}</span>
    {children}
  </div>
);

const ManageLink: React.FC<{ label: string; onClick: () => void }> = ({ label, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="inline-flex items-center gap-1 text-sm font-medium text-primary-600 hover:text-primary-700"
  >
    {label}
    <ArrowUpRight className="h-3.5 w-3.5" />
  </button>
);

export default NodeConfigDrawer;
