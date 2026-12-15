import { useState } from 'react';
import { EntryGate, type TableSession } from './pages/EntryGate';
import { OnlineTable } from './pages/OnlineTable';
import PracticeApp from './pages/PracticeApp';

export default function App() {
  const [mode, setMode] = useState<'online' | 'practice'>('online');
  const [session, setSession] = useState<TableSession | null>(null);

  if (mode === 'practice') {
    return <PracticeApp onExit={() => setMode('online')} />;
  }

  if (session) {
    return <OnlineTable session={session} onLeave={() => setSession(null)} />;
  }

  return (
    <EntryGate
      onEntered={(s) => setSession(s)}
      onEnterPractice={() => setMode('practice')}
    />
  );
}
