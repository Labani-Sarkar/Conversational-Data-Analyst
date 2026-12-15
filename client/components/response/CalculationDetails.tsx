import type { AnsweredResponse } from '@cda/shared';
import { formatMonthKey } from '@/lib/format';
import { CopyIcon } from '../icons';
import c from '../cards.module.css';
import { CopyButton } from './CopyButton';

const ms = (n: number | null) => (n === null ? '—' : `${n < 10 ? n.toFixed(1) : Math.round(n)} ms`);

export function CalculationDetails({ id, res }: { id: string; res: AnsweredResponse }) {
  const { meta } = res;
  return (
    <div id={id} className={c.details}>
      <section>
        <h4>Definitions</h4>
        <dl className={c.defList}>
          <div className={c.defRow}>
            <dt>{res.metric.label}</dt>
            <dd>{res.metric.definition}</dd>
          </div>
          {res.dimensions.map((d) => (
            <div key={d.id} className={c.defRow}>
              <dt>{d.label}</dt>
              <dd>{d.definition}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section>
        <h4>Query</h4>
        <div className={c.sqlBlock}>
          <pre className={c.sql}><code>{res.sql.preview}</code></pre>
          <CopyButton className={`${c.action} ${c.sqlCopy}`} label="Copy SQL" icon={<CopyIcon size={14} />} getText={() => res.sql.preview} />
        </div>
        <p className={c.sqlNote}>
          Generated from an allowlisted catalog and run on a read-only connection with {res.sql.parameterCount} bound
          parameter{res.sql.parameterCount === 1 ? '' : 's'} (shown inline for readability).
        </p>
      </section>

      <section>
        <h4>Execution</h4>
        <dl className={c.metaGrid}>
          <div><dt>Rows returned</dt><dd>{meta.rowCount.toLocaleString('en-IN')}{meta.truncated ? ` (capped at ${meta.maxRows})` : ''}</dd></div>
          <div><dt>Data available</dt><dd>{formatMonthKey(meta.dataRange.from)} – {formatMonthKey(meta.dataRange.to)}</dd></div>
          <div><dt>Parse · query · total</dt><dd>{ms(meta.durationMs.parse)} · {ms(meta.durationMs.query)} · {ms(meta.durationMs.total)}</dd></div>
          <div><dt>Intent provider</dt><dd>{meta.provider}</dd></div>
          <div><dt>Executed at</dt><dd>{new Date(meta.executedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</dd></div>
        </dl>
      </section>
    </div>
  );
}
