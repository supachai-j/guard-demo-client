import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Settings, ShieldCheck, ShieldOff, GitCompare, MessageSquare, ArrowRight, Lock } from 'lucide-react';
import ChatWidget from '../components/ChatWidget';
import LakeraOverlay from '../components/LakeraOverlay';
import ScenarioSwitcher from '../components/ScenarioSwitcher';
import CompareDialog from '../components/CompareDialog';
import UIToggles from '../components/UIToggles';
import DemoDataPlane from '../components/flow/DemoDataPlane';
import { AppConfig } from '../types';
import { apiService } from '../services/api';
import { useUI } from '../i18n/UIContext';
import { guardrailShortLabel } from '../i18n/guardrailLabel';

const LandingPage: React.FC = () => {
  const { t } = useUI();
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [isLakeraOverlayOpen, setIsLakeraOverlayOpen] = useState(false);
  const [isLakeraEnabled, setIsLakeraEnabled] = useState(false);
  const [isChatExpanded, setIsChatExpanded] = useState(false);
  const [isCompareOpen, setIsCompareOpen] = useState(false);

  useEffect(() => {
    loadConfig();
  }, []);

  const loadConfig = async () => {
    try {
      const configData = await apiService.getConfig();
      setConfig(configData);
      setIsLakeraEnabled(configData.lakera_enabled);
      applyTheme(configData.theme);
    } catch (error) {
      console.error('Failed to load config:', error);
    }
  };

  const applyTheme = (theme?: string) => {
    const themes = ['blue', 'emerald', 'purple', 'amber'];
    const body = document.body;
    themes.forEach(t => body.classList.remove(`theme-${t}`));
    const key = theme && themes.includes(theme) ? theme : 'blue';
    body.classList.add(`theme-${key}`);
  };

  const handleLakeraToggle = (enabled: boolean) => {
    setIsLakeraOverlayOpen(enabled);
  };

  const handleOpenChat = () => {
    setIsChatExpanded(true);
  };

  if (!config) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas">
        <div className="animate-spin rounded-full h-8 w-8 border-2 border-line border-t-primary-600"></div>
      </div>
    );
  }

  const providerLabel = guardrailShortLabel(config?.guardrail_provider);
  const feats = [
    { title: t('feat1Title'), body: t('feat1Body') },
    { title: t('feat2Title'), body: t('feat2Body') },
    { title: t('feat3Title'), body: t('feat3Body') },
  ];

  return (
    <div className="min-h-screen bg-canvas text-ink">
      {/* Scenario switcher — one-click demo company loader */}
      <ScenarioSwitcher
        activeBusinessName={config.business_name}
        onApplied={loadConfig}
      />

      {/* Top bar */}
      <header className="sticky top-0 z-30 border-b border-line bg-surface/85 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex h-16 items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3">
              {config.logo_url && (
                <img src={config.logo_url} alt="" className="h-8 w-auto shrink-0" />
              )}
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold leading-tight text-ink">
                  {config.business_name}
                </p>
                <p className="truncate text-xs leading-tight text-ink-muted">{config.tagline}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-3">
              {/* Guardrail status pill — live from config */}
              <span
                className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium sm:inline-flex ${
                  isLakeraEnabled
                    ? 'border-success/30 bg-success-bg text-success'
                    : 'border-line bg-elevated text-ink-muted'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${isLakeraEnabled ? 'bg-success' : 'bg-ink-subtle'}`} />
                {isLakeraEnabled ? t('guardActive') : t('guardInactive')}
                {isLakeraEnabled && <span className="font-normal opacity-70">· {providerLabel}</span>}
              </span>

              <UIToggles />

              <Link
                to="/admin"
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-medium text-ink-muted transition-colors hover:bg-elevated hover:text-ink"
              >
                <Settings className="h-4 w-4" />
                <span className="hidden sm:inline">{t('adminLink')}</span>
              </Link>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        {/* Hero */}
        <section className="grid items-center gap-10 py-14 lg:grid-cols-[1.05fr_.95fr] lg:py-20">
          <div>
            <h1 className="text-balance text-4xl font-bold leading-[1.1] tracking-tight text-ink sm:text-5xl">
              {config.hero_text || config.business_name}
            </h1>
            <p className="mt-5 max-w-xl text-pretty text-lg leading-relaxed text-ink-muted">
              {t('landingHeroSub', { business: config.business_name ?? '' })}
            </p>

            <div className="mt-8 flex flex-wrap gap-3">
              <button
                onClick={() => setIsCompareOpen(true)}
                title={t('compareCtaTooltip', { provider: providerLabel })}
                className="inline-flex items-center gap-2 rounded-lg bg-primary-600 px-5 py-3 font-medium text-white shadow-sm transition-colors hover:bg-primary-700"
              >
                <GitCompare className="h-4 w-4" />
                {t('compareCta')}
              </button>
              <button
                onClick={handleOpenChat}
                className="inline-flex items-center gap-2 rounded-lg border border-line-strong bg-surface px-5 py-3 font-medium text-ink transition-colors hover:bg-elevated"
              >
                <MessageSquare className="h-4 w-4" />
                {t('getStarted')}
              </button>
            </div>
          </div>

          {config.hero_image_url && (
            <div className="lg:justify-self-end">
              <img
                src={config.hero_image_url}
                alt=""
                className="w-full rounded-card border border-line shadow-panel"
              />
            </div>
          )}
        </section>

        {/* With vs. without showcase — the demo's whole point, up front */}
        <section className="pb-14 lg:pb-20">
          <div className="overflow-hidden rounded-card border border-line bg-surface shadow-panel">
            <div className="border-b border-line px-6 py-5 sm:px-8">
              <h2 className="text-xl font-semibold text-ink">{t('landingShowcaseTitle')}</h2>
              <p className="mt-1 text-sm text-ink-muted">{t('landingShowcaseSubtitle')}</p>
            </div>

            <div className="grid gap-px bg-line md:grid-cols-2">
              {/* Without guardrail */}
              <div className="bg-surface p-6 sm:p-8">
                <div className="flex flex-wrap items-center gap-2">
                  <ShieldOff className="h-5 w-5 text-danger" />
                  <span className="font-semibold text-ink">{t('withoutGuard')}</span>
                  <span className="rounded-full bg-danger-bg px-2 py-0.5 text-xs font-semibold text-danger">
                    {t('unfiltered')}
                  </span>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-ink-muted">{t('landingUnprotectedBody')}</p>
                <div className="mt-4 overflow-x-auto rounded-lg border border-danger/25 bg-danger-bg/60 p-3 font-mono text-xs leading-relaxed text-ink">
                  Melissa Williams · SSN 954-14-1488 · Visa 4498 1904 4287 9904
                </div>
              </div>

              {/* With guardrail */}
              <div className="bg-surface p-6 sm:p-8">
                <div className="flex flex-wrap items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-success" />
                  <span className="font-semibold text-ink">
                    {t('withGuard')} {providerLabel}
                  </span>
                  <span className="rounded-full bg-success-bg px-2 py-0.5 text-xs font-semibold text-success">
                    {t('blocked')}
                  </span>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-ink-muted">{t('landingProtectedBody')}</p>
                <div className="mt-4 flex items-center gap-2 rounded-lg border border-success/25 bg-success-bg/50 p-3 text-xs text-ink-muted">
                  <Lock className="h-3.5 w-3.5 shrink-0 text-success" />
                  This content has been moderated and blocked.
                </div>
              </div>
            </div>

            <div className="flex justify-center border-t border-line px-6 py-5 sm:px-8">
              <button
                onClick={() => setIsCompareOpen(true)}
                className="group inline-flex items-center gap-2 rounded-lg bg-primary-600 px-5 py-2.5 font-medium text-white shadow-sm transition-colors hover:bg-primary-700"
              >
                {t('landingRunCompare')}
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </button>
            </div>
          </div>

          {/* Trust row — the three differentiators, editorial (not a card grid) */}
          <div className="mt-12 grid gap-x-10 gap-y-8 sm:grid-cols-3">
            {feats.map((f, i) => (
              <div key={i} className="border-t border-line pt-4">
                <ShieldCheck className="h-5 w-5 text-primary-600" />
                <h3 className="mt-3 font-semibold text-ink">{f.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{f.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Live, read-only view of the request pipeline — animates off the
            visitor's own Compare / Chat activity via flowBus. */}
        <DemoDataPlane config={config} />
      </main>

      {/* Chat Widget */}
      <ChatWidget 
        onLakeraToggle={handleLakeraToggle}
        forceExpanded={isChatExpanded}
        onExpandedChange={setIsChatExpanded}
        config={config}
      />

      {/* Guardrail overlay */}
      <LakeraOverlay
        isOpen={isLakeraOverlayOpen}
        onClose={() => setIsLakeraOverlayOpen(false)}
        config={config}
      />

      {/* Side-by-side compare modal */}
      <CompareDialog
        isOpen={isCompareOpen}
        onClose={() => setIsCompareOpen(false)}
      />
    </div>
  );
};

export default LandingPage;

