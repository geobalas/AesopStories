import { useEffect, useState } from 'react';
import { useStore } from '../../state/store';
import { Canvas } from '../canvas/Canvas';
import { CompareDialog, VersionsPanel } from '../panels';
import { StartScreen } from '../start';
import { Banners, Toast } from './Banners';
import { memoryReady, session } from './sessionInstance';
import { TopBar } from './TopBar';
import { useSessionEvents } from './useSessionEvents';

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
        <>
          <TopBar />
          <Banners />
          <div className="workspace">
            <Canvas />
            <VersionsPanel />
          </div>
          <CompareDialog />
        </>
      ) : (
        <StartScreen />
      )}
      <Toast />
    </div>
  );
}
