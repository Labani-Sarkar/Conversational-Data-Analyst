import { AlertIcon, BanIcon, HelpIcon, RetryIcon } from '../icons';
import c from '../cards.module.css';

interface ChipProps {
  disabled: boolean;
  onAsk(question: string): void;
}

export function ClarificationCard({ message, options, disabled, onAsk }: ChipProps & { message: string; options: string[] }) {
  return (
    <article className={`${c.card} ${c.statusCard} ${c.clarify}`} aria-label="Clarification needed">
      <span className={c.statusIcon}><HelpIcon /></span>
      <div>
        <p className={c.statusTitle}>A little more detail, please</p>
        <p className={c.statusMessage}>{message}</p>
        <div className={c.chips}>
          {options.map((o) => (
            <button key={o} type="button" className={c.chip} disabled={disabled} onClick={() => onAsk(o)}>{o}</button>
          ))}
        </div>
      </div>
    </article>
  );
}

export function UnsupportedCard({ message, suggestions, disabled, onAsk }: ChipProps & { message: string; suggestions: string[] }) {
  return (
    <article className={`${c.card} ${c.statusCard} ${c.unsupported}`} aria-label="Not supported">
      <span className={c.statusIcon}><BanIcon /></span>
      <div>
        <p className={c.statusTitle}>I can’t answer that from this data</p>
        <p className={c.statusMessage}>{message}</p>
        {suggestions.length > 0 && (
          <>
            <p className={c.chipsLabel}>Try instead</p>
            <div className={c.chips}>
              {suggestions.map((s) => (
                <button key={s} type="button" className={c.chip} disabled={disabled} onClick={() => onAsk(s)}>{s}</button>
              ))}
            </div>
          </>
        )}
      </div>
    </article>
  );
}

export function ErrorCard({ message, disabled, onRetry }: { message: string; disabled: boolean; onRetry(): void }) {
  return (
    <article className={`${c.card} ${c.statusCard} ${c.error}`} role="alert">
      <span className={c.statusIcon}><AlertIcon /></span>
      <div>
        <p className={c.statusTitle}>Something went wrong</p>
        <p className={c.statusMessage}>{message}</p>
        <button type="button" className={c.retry} onClick={onRetry} disabled={disabled}>
          <RetryIcon size={15} /> Retry
        </button>
      </div>
    </article>
  );
}

export function LoadingCard() {
  return (
    <article className={`${c.card} ${c.loading}`} aria-busy="true" aria-label="Analysing">
      <p className={c.loadingLabel}>
        <span className={c.dots} aria-hidden="true"><span /><span /><span /></span>
        Analysing your question…
      </p>
      <div className={c.skeleton} style={{ width: '72%' }} />
      <div className={c.skeleton} style={{ width: '46%' }} />
      <div className={`${c.skeleton} ${c.skeletonBlock}`} />
    </article>
  );
}
