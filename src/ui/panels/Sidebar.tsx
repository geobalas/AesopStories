/** The left sidebar (docs/UI_SPEC.md §7): notes, characters, endings, intro and story facts. */
import { useStore } from '../../state/store';
import { CharactersPanel } from './CharactersPanel';
import { EndingsPanel } from './EndingsPanel';
import { FactsPanel } from './FactsPanel';
import { IntroPanel } from './IntroPanel';
import { NotesPanel } from './NotesPanel';

export function Sidebar() {
  const open = useStore((s) => s.panels.sidebarOpen !== false);
  const setPanels = useStore((s) => s.setPanels);
  if (!open) {
    return (
      <aside className="sidebar closed" aria-label="Sidebar">
        <button
          type="button"
          className="btn ghost small"
          title="Show notes, characters, endings, intro and story facts"
          onClick={() => setPanels({ sidebarOpen: true })}
        >
          ›
        </button>
      </aside>
    );
  }
  return (
    <aside className="sidebar" aria-label="Sidebar" data-testid="sidebar">
      <header>
        <span>Story</span>
        <button
          type="button"
          className="btn ghost small"
          title="Hide the sidebar"
          onClick={() => setPanels({ sidebarOpen: false })}
        >
          ‹
        </button>
      </header>
      <div className="sidebar-body">
        <NotesPanel />
        <CharactersPanel />
        <EndingsPanel />
        <IntroPanel />
        <FactsPanel />
      </div>
    </aside>
  );
}
