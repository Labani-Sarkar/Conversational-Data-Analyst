'use client';

import type { Conversation } from '@/lib/conversations';
import { CloseIcon, LogoMark, PlusIcon, TrashIcon } from './icons';
import s from './shell.module.css';

interface Props {
  conversations: Conversation[];
  activeId: string | null;
  open: boolean;
  onNewChat(): void;
  onSelect(id: string): void;
  onDelete(id: string): void;
  onClose(): void;
}

export function Sidebar({ conversations, activeId, open, onNewChat, onSelect, onDelete, onClose }: Props) {
  return (
    <aside className={`${s.sidebar} ${open ? s.sidebarOpen : ''}`} aria-label="Sidebar">
      <div className={s.brand}>
        <LogoMark />
        <div className={s.brandText}>
          <strong>Data Analyst</strong>
          <span>Banking analytics</span>
        </div>
        <button type="button" className={`${s.iconButton} ${s.mobileOnly} ${s.closeSidebar}`} onClick={onClose} aria-label="Close sidebar">
          <CloseIcon />
        </button>
      </div>

      <button type="button" className={s.newChat} onClick={onNewChat}>
        <PlusIcon size={16} /> New chat
      </button>

      <nav className={s.history} aria-label="Conversations">
        <h2 className={s.historyHeading}>Recent</h2>
        {conversations.length === 0 ? (
          <p className={s.historyEmpty}>Your conversations will appear here.</p>
        ) : (
          <ul className={s.historyList}>
            {conversations.map((c) => (
              <li key={c.id} className={`${s.historyItem} ${c.id === activeId ? s.historyItemActive : ''}`}>
                <button
                  type="button"
                  className={s.historyButton}
                  onClick={() => onSelect(c.id)}
                  aria-current={c.id === activeId ? 'page' : undefined}
                  title={c.title}
                >
                  {c.title}
                </button>
                <button type="button" className={s.historyDelete} onClick={() => onDelete(c.id)} aria-label={`Delete conversation: ${c.title}`}>
                  <TrashIcon size={15} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </nav>

      <footer className={s.sidebarFooter}>
        <span className={s.liveDot} aria-hidden="true" />
        Read-only analytics · synthetic data
      </footer>
    </aside>
  );
}
