'use client';

import type { ChartSpec, TableResult } from '@cda/shared';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

const COLORS = ['#2563eb', '#f97316', '#16a34a', '#9333ea'] as const;
const colorAt = (i: number): string => COLORS[i % COLORS.length] ?? COLORS[0];

export function ResultChart({ spec, table }: { spec: ChartSpec; table: TableResult }) {
  const Chart = spec.type === 'line' ? LineChart : BarChart;
  return (
    <div className="chart">
      <ResponsiveContainer width="100%" height={280}>
        <Chart data={table.rows} margin={{ top: 8, right: 16, bottom: 8, left: 8 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey={spec.xKey} />
          <YAxis />
          <Tooltip />
          <Legend />
          {spec.yKeys.map((key, i) =>
            spec.type === 'line' ? (
              <Line key={key} dataKey={key} stroke={colorAt(i)} dot={false} />
            ) : (
              <Bar key={key} dataKey={key} fill={colorAt(i)} />
            ),
          )}
        </Chart>
      </ResponsiveContainer>
    </div>
  );
}
