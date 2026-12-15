'use client';

import type { AnsweredResponse } from '@cda/shared';
import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
  type TooltipValueType as ValueType,
} from 'recharts';
import type { NameType } from 'recharts/types/component/DefaultTooltipContent';
import { formatAxis, formatCell } from '@/lib/format';
import { metricColumn, shapeChartData } from '@/lib/insights';
import c from '../cards.module.css';

const SERIES = Array.from({ length: 8 }, (_, i) => `var(--series-${i + 1})`);
const colorAt = (i: number): string => SERIES[i % SERIES.length] ?? 'var(--series-1)';
const AXIS = { fontSize: 12, fill: 'var(--text-muted)' };

export function ResultChart({ res }: { res: AnsweredResponse }) {
  const shaped = useMemo(() => shapeChartData(res), [res]);
  const chart = res.chart;
  if (!shaped || !chart) return null;

  const metric = metricColumn(res);
  const unit = chart.unit;
  const multi = shaped.series.length > 1;
  const name = (key: string) => (multi ? key : metric.label);
  const tooltip = (props: TooltipContentProps<ValueType, NameType>) => <ChartTooltip {...props} res={res} name={name} />;

  // Long category labels (customers, branches) or many bars read better horizontally.
  const longest = Math.max(...shaped.data.map((d) => String(d.x).length));
  const horizontal = chart.type === 'bar' && (longest > 14 || shaped.data.length > 8) && !multi;

  let body: React.ReactElement;
  if (chart.type === 'line') {
    body = (
      <LineChart data={shaped.data} margin={{ top: 8, right: 16, bottom: 4, left: 8 }}>
        <CartesianGrid vertical={false} stroke="var(--gray-100)" />
        <XAxis dataKey="x" tick={AXIS} tickLine={false} axisLine={{ stroke: 'var(--gray-300)' }} minTickGap={12} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} width={64} tickFormatter={(v: number) => formatAxis(v, unit)} />
        <Tooltip content={tooltip} cursor={{ stroke: 'var(--gray-300)', strokeWidth: 1 }} />
        {shaped.series.map((key, i) => (
          <Line
            key={key}
            dataKey={key}
            name={name(key)}
            type="linear"
            stroke={colorAt(i)}
            strokeWidth={2}
            dot={shaped.data.length <= 16 ? { r: 3.5, strokeWidth: 2, stroke: 'var(--surface)', fill: colorAt(i) } : false}
            activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--surface)', fill: colorAt(i) }}
            connectNulls={false}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    );
  } else if (horizontal) {
    body = (
      <BarChart data={shaped.data} layout="vertical" margin={{ top: 4, right: 20, bottom: 4, left: 8 }} barCategoryGap="28%">
        <CartesianGrid horizontal={false} stroke="var(--gray-100)" />
        <XAxis type="number" tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v: number) => formatAxis(v, unit)} />
        <YAxis type="category" dataKey="x" tick={AXIS} tickLine={false} axisLine={{ stroke: 'var(--gray-300)' }} width={Math.min(180, longest * 7 + 12)} interval={0} />
        <Tooltip content={tooltip} cursor={{ fill: 'var(--navy-50)' }} />
        <Bar dataKey={chart.yKey} name={metric.label} fill={colorAt(0)} maxBarSize={24} radius={[0, 4, 4, 0]} isAnimationActive={false} />
      </BarChart>
    );
  } else {
    body = (
      <BarChart data={shaped.data} margin={{ top: 8, right: 16, bottom: 4, left: 8 }} barGap={2} barCategoryGap="24%">
        <CartesianGrid vertical={false} stroke="var(--gray-100)" />
        <XAxis dataKey="x" tick={AXIS} tickLine={false} axisLine={{ stroke: 'var(--gray-300)' }} interval={0} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} width={64} tickFormatter={(v: number) => formatAxis(v, unit)} />
        <Tooltip content={tooltip} cursor={{ fill: 'var(--navy-50)' }} />
        {shaped.series.map((key, i) => (
          <Bar key={key} dataKey={key} name={name(key)} fill={colorAt(i)} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        ))}
      </BarChart>
    );
  }

  const height = horizontal ? Math.max(180, shaped.data.length * 36 + 40) : 300;
  return (
    <div className={c.chartArea}>
      {multi && (
        <ul className={c.legend} aria-label="Legend">
          {shaped.series.map((key, i) => (
            <li key={key}>
              <span className={c.swatch} style={{ background: colorAt(i) }} aria-hidden="true" />
              {key}
            </li>
          ))}
        </ul>
      )}
      <div style={{ width: '100%', height }} role="img" aria-label={`${chart.title}. Switch to the table view for exact values.`}>
        <ResponsiveContainer width="100%" height="100%">{body}</ResponsiveContainer>
      </div>
      {shaped.hiddenSeries > 0 && (
        <p className={c.interpretation} style={{ margin: '6px 16px 0' }}>
          {shaped.hiddenSeries} more series are shown in the table view.
        </p>
      )}
    </div>
  );
}

/** Tooltip in text tokens; colour only on the swatch. Shows supporting numbers for single-series bars. */
function ChartTooltip({ active, payload, label, res, name }: TooltipContentProps<ValueType, NameType> & { res: AnsweredResponse; name(key: string): string }) {
  if (!active || !payload?.length) return null;
  const metric = metricColumn(res);
  const point = payload[0]?.payload as Record<string, unknown> | undefined;
  const sourceRow = typeof point?.__i === 'number' ? res.rows[point.__i] : undefined;
  const supporting = sourceRow ? res.columns.filter((col) => col.role === 'supporting') : [];
  return (
    <div className={c.tooltip}>
      <p className={c.tooltipTitle}>{label}</p>
      {payload.map((p) => (
        <div key={String(p.dataKey)} className={c.tooltipRow}>
          <span className={c.tooltipName}>
            <span className={c.swatch} style={{ background: String(p.color ?? p.fill ?? 'var(--series-1)') }} aria-hidden="true" />
            {name(String(p.dataKey))}
          </span>
          <strong>{formatCell(metric, typeof p.value === 'number' ? p.value : null, 'compact')}</strong>
        </div>
      ))}
      {supporting.length > 0 && (
        <p className={c.tooltipNote}>
          {supporting.map((col) => `${col.label}: ${formatCell(col, sourceRow?.[col.key])}`).join(' · ')}
        </p>
      )}
    </div>
  );
}
