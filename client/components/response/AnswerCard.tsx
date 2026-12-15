'use client';

import type { AnsweredResponse } from '@cda/shared';
import { useId, useMemo, useState } from 'react';
import { exportFilename, toCsv, toTsv } from '@/lib/format';
import { computeKpis } from '@/lib/insights';
import { ChartIcon, ChevronDownIcon, CopyIcon, DownloadIcon, InfoIcon, TableIcon } from '../icons';
import c from '../cards.module.css';
import { CalculationDetails } from './CalculationDetails';
import { CopyButton } from './CopyButton';
import { KpiStrip } from './KpiStrip';
import { ResultChart } from './ResultChart';
import { ResultTable } from './ResultTable';

export function AnswerCard({ res }: { res: AnsweredResponse }) {
  const kpis = useMemo(() => computeKpis(res), [res]);
  const hasChart = res.chart !== null && res.chart.type !== 'kpi' && res.rows.length > 1;
  const showTable = res.rows.length > 1 || res.columns.length > 2;
  const [view, setView] = useState<'chart' | 'table'>(hasChart ? 'chart' : 'table');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsId = useId();
  const empty = res.rows.length === 0;

  function downloadCsv() {
    const blob = new Blob([`﻿${toCsv(res)}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: exportFilename(res.chart?.title ?? res.metric.label) });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return (
    <article className={c.card} aria-label="Answer">
      <div className={c.cardBody}>
        <header className={c.cardHeader}>
          <span className={c.metricBadge}>
            <ChartIcon size={13} /> {res.metric.label}
          </span>
          <p className={c.answer}>{res.answer}</p>
          <p className={c.interpretation}>Interpreted as: {res.interpretation}</p>
        </header>

        {empty ? (
          <div className={c.emptyResult}>
            <InfoIcon size={16} /> No matching records for this question. Try widening the time range or removing a filter.
          </div>
        ) : (
          <>
            <KpiStrip kpis={kpis} />
            {showTable && (
              <section className={c.result} aria-label="Result">
                <div className={c.resultHeader}>
                  <h3 className={c.resultTitle}>{res.chart?.title ?? res.metric.label}</h3>
                  {hasChart && (
                    <div className={c.toggle} role="group" aria-label="Result view">
                      <button type="button" aria-pressed={view === 'chart'} onClick={() => setView('chart')}>
                        <ChartIcon size={14} /> Chart
                      </button>
                      <button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')}>
                        <TableIcon size={14} /> Table
                      </button>
                    </div>
                  )}
                </div>
                {view === 'chart' && hasChart ? <ResultChart res={res} /> : <ResultTable res={res} />}
                {res.meta.truncated && (
                  <div className={c.notice}>
                    <InfoIcon size={14} /> Showing the first {res.meta.maxRows} rows. Narrow the question for a complete result.
                  </div>
                )}
              </section>
            )}
          </>
        )}

        {res.assumptions.length > 0 && (
          <div className={c.assumptions}>
            <InfoIcon size={15} />
            <ul aria-label="Assumptions">
              {res.assumptions.map((a) => <li key={a}>{a}</li>)}
            </ul>
          </div>
        )}
      </div>

      <div className={c.actions}>
        <CopyButton label="Copy answer" icon={<CopyIcon size={15} />} getText={() => res.answer} />
        {!empty && <CopyButton label="Copy data" ariaLabel="Copy data as tab-separated values" icon={<TableIcon size={15} />} getText={() => toTsv(res)} />}
        {!empty && (
          <button type="button" className={c.action} onClick={downloadCsv} aria-label="Export CSV">
            <DownloadIcon size={15} /> <span className={c.actionLabel}>Export CSV</span>
          </button>
        )}
        <span className={c.spacer} />
        <button
          type="button"
          className={c.action}
          aria-expanded={detailsOpen}
          aria-controls={detailsId}
          onClick={() => setDetailsOpen((o) => !o)}
        >
          How this was calculated
          <ChevronDownIcon size={15} className={`${c.chevron} ${detailsOpen ? c.chevronOpen : ''}`} />
        </button>
      </div>
      {detailsOpen && <CalculationDetails id={detailsId} res={res} />}
    </article>
  );
}
