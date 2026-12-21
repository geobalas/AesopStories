import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../../state/store';
import { Canvas } from '../canvas/Canvas';
import {
  CompareDialog,
  ProblemsByKnotContext,
  ProblemsPanel,
  VersionsPanel,
  groupByKnot,
  useProblems,
} from '../panels';
import { StartScreen } from '../start';
import { Banners, Toast } from './Banners';
import { memoryReady, session } from './sessionInstance';
import { TopBar } from './TopBar';
import { ErrorBoundary } from './ErrorBoundary';
import { Sidebar } from '../panels/Sidebar';
import { RawInkEditor } from '../raw/RawInkEditor';
import { NotesOverlay } from '../panels/NotesPanel';
import { PlayPanel } from '../play/PlayPanel';
import { Inspector } from '../inspector';
import { useCompiler } from './useCompiler';
import { useSessionEvents } from './useSessionEvents';

function Editor() {
  useCompiler();
  const problems = useProblems();
  const byKnot = useMemo(() => groupByKnot(problems), [problems]);
  const playOpen = useStore((s) => s.playOpen);
  return (
    <ProblemsByKnotContext.Provider value={byKnot}>
      <TopBar problems={problems} />
      <Banners />
      <div className="workspace">
        <Sidebar />
        <div className="main-column">
          <Canvas />
          <ProblemsPanel problems={problems} />
          <NotesOverlay />
        </div>
        {playOpen ? <PlayPanel /> : <Inspector />}
        <VersionsPanel />
      </div>
      <CompareDialog />
      <RawInkEditor />
    </ProblemsByKnotContext.Provider>
  );
}

export function App() {
  const hasStory = useStore((s) => s.sources !== null);
  const [ready, setReady] = useState(false);
  useSessionEvents();

  useEffect(() => {
    void memoryReady.then(async () => {
      const fixture = new URLSearchParams(window.location.search).get('fixture');
      if (fixture && session.env.kind === 'memory') await session.openMemory(fixture);
      setReady(true);
    });
  }, []);

  if (!ready) return <div className="app" />;
  return (
    <div className="app">
      {hasStory ? (
        <ErrorBoundary onLeave={() => void session.close()}>
          <Editor />
        </ErrorBoundary>
      ) : (
        <StartScreen />
      )}
      <Toast />
    </div>
  );
}
