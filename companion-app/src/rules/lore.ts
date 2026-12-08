// A rules module's lore outline (history, calendar, cultures and so on) (lore.json, format hexmarch-lore/1): chapter, section and
// topic headings with book pages only; the text stays in the book (Heph 2026-12-08).
import { CORE_RULES } from './core-modules';

export interface LoreTopic { name: string; page?: number }
export interface LoreSection extends LoreTopic { topics?: LoreTopic[] }
export interface LoreChapter extends LoreTopic { sections?: LoreSection[] }
export interface Lore { format?: string; source?: string; pages?: [number, number]; chapters?: LoreChapter[] }

const files = import.meta.glob<Lore>('../../../modules/*-core/lore.json', { eager: true, import: 'default' });

// The lore of the module that provides a ruleset, or null.
export function loreFor(ruleset: string): Lore | null {
  const mod = CORE_RULES[ruleset]?.module;
  if (!mod) return null;
  const hit = Object.entries(files).find(([path]) => path.includes(`/${mod}/lore.json`));
  return hit && Array.isArray(hit[1]?.chapters) ? hit[1] : null;
}
