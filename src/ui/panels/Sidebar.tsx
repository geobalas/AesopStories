/** The left sidebar (docs/UI_SPEC.md §7): characters, endings and story facts. */
import { useStore } from '../../state/store';
import { CharactersPanel } from './CharactersPanel';
import { EndingsPanel } from './EndingsPanel';
import { FactsPanel } from './FactsPanel';

export function Sidebar() {
  const open = useStore((s) => s.panels.sidebarOpen !== false);
  const setPanels = useStore((s) => s.setPanels);
  if (!open) {
    return (
      <aside className="sidebar closed" aria-label="Sidebar">
        <button
          type="button"
          className="btn ghost small"
          title="Show characters, endings and story facts"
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
        <CharactersPanel />
        <EndingsPanel />
        <FactsPanel />
      </div>
    </aside>
  );
}
