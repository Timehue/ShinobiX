import { createContext, type RefObject } from 'react';
/** Task controls share the walker's crossing state, including newly loaded residents. */
export const WorldCrossing = createContext(false);
/** Render/sensing coordinates; authoritative zone membership still belongs to the server. */
export const WorldPlayerPosition = createContext<RefObject<{ sector: number; col: number; row: number } | null> | null>(null);
