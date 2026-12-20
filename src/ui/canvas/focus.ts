import { createContext, useContext } from 'react';

/** Centres the canvas on a scene card, or an item in it (back-edge chips, problems). */
export const FocusSceneContext = createContext<(scene: string, cstId?: number) => void>(() => {});

export const useFocusScene = () => useContext(FocusSceneContext);
