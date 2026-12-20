import { createContext, useContext } from 'react';

/** The scene a card shows, for components inside it. */
export const CardContext = createContext<{ knot: string; knotId?: number }>({ knot: '' });
export const useCard = () => useContext(CardContext);
