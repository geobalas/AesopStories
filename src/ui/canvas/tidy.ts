import { layoutInWorker } from '../../layout/elkClient';
import { estimateCardSize } from '../../layout/sizes';
import { useStore } from '../../state/store';

/** "Tidy up": a fresh automatic layout for every scene, as one undoable edit. */
export async function tidyUp(): Promise<void> {
  const view = useStore.getState().derived?.view;
  if (!view) return;
  const { result } = await layoutInWorker({
    lanes: view.lanes.map((l) => ({ id: l.id, cards: l.cards })),
    sizes: new Map(view.cards.map((c) => [c.id, estimateCardSize(c)])),
    edges: view.edges,
    saved: new Map(),
  });
  const positions = [...result.positions].map(([knot, p]) => ({ knot, x: p.x, y: p.y }));
  useStore.getState().dispatch({ type: 'tidyUp', positions });
}
