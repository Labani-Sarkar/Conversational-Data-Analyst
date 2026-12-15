import type { Turn as TurnModel } from '@/lib/conversations';
import { LogoMark } from '../icons';
import c from '../cards.module.css';
import { AnswerCard } from './AnswerCard';
import { ClarificationCard, ErrorCard, LoadingCard, UnsupportedCard } from './StatusCards';

interface Props {
  turn: TurnModel;
  busy: boolean;
  onAsk(question: string): void;
  onRetry(turnId: string): void;
}

export function Turn({ turn, busy, onAsk, onRetry }: Props) {
  return (
    <div className={c.turn} id={`turn-${turn.id}`}>
      <div className={c.userRow}>
        <p className={c.userBubble}>{turn.question}</p>
      </div>
      <div className={c.assistantRow}>
        <span className={c.avatar}><LogoMark size={30} /></span>
        <TurnBody turn={turn} busy={busy} onAsk={onAsk} onRetry={onRetry} />
      </div>
    </div>
  );
}

// Clarification options name only the missing choice, so they are re-asked together with the original question.
function TurnBody({ turn, busy, onAsk, onRetry }: Props) {
  switch (turn.state) {
    case 'pending':
      return <LoadingCard />;
    case 'error':
      return <ErrorCard message={turn.error.message} disabled={busy} onRetry={() => onRetry(turn.id)} />;
    case 'done': {
      const res = turn.response;
      if (res.status === 'answered') return <AnswerCard res={res} />;
      if (res.status === 'clarification') return <ClarificationCard message={res.message} options={res.options} disabled={busy} onAsk={(option) => onAsk(`${turn.question}: ${option}`)} />;
      return <UnsupportedCard message={res.message} suggestions={res.suggestions} disabled={busy} onAsk={onAsk} />;
    }
  }
}
