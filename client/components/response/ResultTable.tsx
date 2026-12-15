import type { AnsweredResponse } from '@cda/shared';
import { formatCell } from '@/lib/format';
import c from '../cards.module.css';

export function ResultTable({ res }: { res: AnsweredResponse }) {
  return (
    <div className={c.tableWrap} tabIndex={0} role="region" aria-label="Result table">
      <table className={c.table}>
        <thead>
          <tr>
            {res.columns.map((col) => (
              <th key={col.key} scope="col" className={col.type === 'number' ? c.num : undefined}>
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {res.rows.map((row, i) => (
            <tr key={i}>
              {res.columns.map((col) => (
                <td key={col.key} className={`${col.type === 'number' ? c.num : ''} ${col.role === 'metric' ? c.metricCell : ''}`}>
                  {formatCell(col, row[col.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
