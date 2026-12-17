import type { CompactClan } from './compact-hideouts.js';
import type { CompactChapter } from './compact-story.js';

// The speakers of the Compact script. Shared by the scene tables
// (compact-script.ts) and the conditional lines in compact-story.ts.
export type CompactLine = { speaker: string; text: string; portrait?: string };
export type CompactStoryBeat = { title: string; intro: readonly CompactLine[]; close: readonly CompactLine[]; returnLine: string; clan?: CompactClan };
export type CompactStoryScript = Readonly<Record<CompactChapter, CompactStoryBeat>>;

export const R = (text: string): CompactLine => ({ speaker: 'Ritsu', text, portrait: '/portraits/wanderer-courier.webp' });
export const K = (text: string): CompactLine => ({ speaker: 'Kuroto', text, portrait: '/npc-portraits/kuroto.avif' });
export const I = (text: string): CompactLine => ({ speaker: 'Renji', text, portrait: '/npc-portraits/renji.avif' });
export const V = (text: string): CompactLine => ({ speaker: 'Virath', text, portrait: '/npc-portraits/virath.avif' });
export const n = (text: string): CompactLine => ({ speaker: 'Narrator', text });
export const p = (text: string): CompactLine => ({ speaker: 'Player', text });
export const kat = (text: string): CompactLine => ({ speaker: 'Kat', text, portrait: '/npc-portraits/kat.avif' });
export const carter = (text: string): CompactLine => ({ speaker: 'Carter', text });
