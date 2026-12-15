import type { Kpi } from '@/lib/insights';
import { formatCell } from '@/lib/format';
import c from '../cards.module.css';

export function KpiStrip({ kpis }: { kpis: Kpi[] }) {
  const hero = kpis.length <= 3;
  return (
    <div className={c.kpis} role="list" aria-label="Key figures">
      {kpis.map((k) => (
        <div key={k.label} role="listitem" className={`${c.kpi} ${k.emphasis ? c.kpiEmphasis : ''} ${hero && k.emphasis ? c.kpiHero : ''}`}>
          <span className={c.kpiLabel}>{k.label}</span>
          <span className={c.kpiValue} title={formatCell(k.column, k.value, 'precise')}>
            {formatCell(k.column, k.value, 'compact')}
          </span>
          {k.caption && <span className={c.kpiCaption} title={k.caption}>{k.caption}</span>}
        </div>
      ))}
    </div>
  );
}
