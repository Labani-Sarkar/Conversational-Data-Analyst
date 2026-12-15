import { Chat } from '@/components/Chat';

export default function HomePage() {
  return (
    <main className="container">
      <header>
        <h1>Conversational Data Analyst</h1>
        <p className="muted">Ask questions about customers, accounts and transactions.</p>
      </header>
      <Chat />
    </main>
  );
}
