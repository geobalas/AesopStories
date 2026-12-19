import { createContext, useContext } from 'react';

/** Centres the canvas on a scene card (used by back-edge chips). */
export const FocusSceneContext = createContext<(scene: string) => void>(() => {});

export const useFocusScene = () => useContext(FocusSceneContext);
