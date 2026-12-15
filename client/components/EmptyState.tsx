import type { ComponentType } from 'react';
import { BuildingIcon, LockIcon, LogoMark, PercentIcon, TrendIcon, UsersIcon, ChartIcon } from './icons';
import s from './shell.module.css';

/** Starter prompts: questions, never precomputed answers. */
const SUGGESTIONS: { category: string; question: string; icon: ComponentType<{ size?: number }> }[] = [
  { category: 'Applications', question: 'Which branch had the highest loan application volume last quarter?', icon: BuildingIcon },
  { category: 'Approval', question: 'What is the approval rate for each customer segment in Q3?', icon: PercentIcon },
  { category: 'Transactions', question: 'Show monthly transaction value for Retail customers in Mumbai', icon: TrendIcon },
  { category: 'Customers', question: 'Top 5 customers by average transaction value since October', icon: UsersIcon },
  { category: 'Risk', question: 'Rejection rate by product', icon: ChartIcon },
  { category: 'Trends', question: 'Transaction count by region and month', icon: TrendIcon },
];

export function EmptyState({ onAsk }: { onAsk(question: string): void }) {
  return (
    <div className={s.welcome}>
      <LogoMark size={48} />
      <h1>What would you like to know?</h1>
      <p>
        Ask in plain language about loan applications, approval and rejection rates, and transactions across branches,
        segments, customers and months.
      </p>
      <div className={s.suggestions}>
        {SUGGESTIONS.map(({ category, question, icon: Icon }) => (
          <button key={question} type="button" className={s.suggestion} onClick={() => onAsk(question)}>
            <span className={s.suggestionIcon}>
              <Icon size={17} />
            </span>
            <span className={s.suggestionText}>
              <small>{category}</small>
              <span>{question}</span>
            </span>
          </button>
        ))}
      </div>
      <div className={s.capabilities}>
        <span><LockIcon size={14} /> Read-only access</span>
        <span><ChartIcon size={14} /> Charts, tables &amp; CSV export</span>
        <span><PercentIcon size={14} /> Transparent calculations</span>
      </div>
    </div>
  );
}
