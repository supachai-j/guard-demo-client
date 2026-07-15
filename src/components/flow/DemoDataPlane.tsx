import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Radio } from 'lucide-react';
import { AppConfig } from '../../types';
import { useUI } from '../../i18n/UIContext';
import { FlowCanvas } from './FlowCanvas';
import { LiveState, parseFlowLayout } from './pipeline';
import { flowBus } from './flowBus';

interface Props {
  config: AppConfig;
}

// Customer-facing, read-only view of the request pipeline. It animates off the
// visitor's own Compare / Chat actions via flowBus (no admin auth, no audit
// stream) and honors any arrangement the operator saved in config.flow_layout.
const DemoDataPlane: React.FC<Props> = ({ config }) => {
  const { t } = useUI();
  const [live, setLive] = useState<LiveState | null>(null);
  const [active, setActive] = useState(false);
  const clearTimer = useRef<ReturnType<typeof setTimeout>>();

  const layout = useMemo(() => parseFlowLayout(config.flow_layout), [config.flow_layout]);

  useEffect(() => {
    const unsub = flowBus.subscribe((signal) => {
      setLive(signal);
      setActive(true);
      clearTimeout(clearTimer.current);
      // Hold a verdict longer than a bare in-flight pulse so it's readable.
      const hold = signal.blocked || signal.flagged ? 3400 : 2400;
      clearTimer.current = setTimeout(() => { setLive(null); setActive(false); }, hold);
    });
    return () => { unsub(); clearTimeout(clearTimer.current); };
  }, []);

  return (
    <section className="pb-14 lg:pb-20">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-ink">{t('demoFlowTitle')}</h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-muted">{t('demoFlowSubtitle')}</p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
            active
              ? live?.blocked || live?.flagged
                ? 'border-danger/30 bg-danger-bg text-danger'
                : 'border-primary-500/30 bg-primary-500/10 text-primary-600'
              : 'border-line bg-elevated text-ink-muted'
          }`}
        >
          <Radio className={`h-3.5 w-3.5 ${active ? 'animate-pulse' : ''}`} />
          {active ? t('demoFlowLive') : t('demoFlowIdle')}
        </span>
      </div>

      <FlowCanvas config={config} live={live} mode="view" layout={layout} className="h-[380px] w-full sm:h-[440px]" />
    </section>
  );
};

export default DemoDataPlane;
