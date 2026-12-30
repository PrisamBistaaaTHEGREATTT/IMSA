import type { SectionId } from '../components/Sections';

/** V4 destinations. The Universe is the landing experience. */
export type Destination =
  | 'universe' | 'import' | 'projects' | 'search' | 'memories' | 'assistant' | 'settings'
  | 'connections' | 'dashboard';

/** V4 primary navigation (brief order). Connections/Dashboard remain reachable
 *  as secondary views inside Memories/Projects, not top-level destinations. */
export const DESTINATIONS: Array<{ id: Destination; label: string; shortLabel?: string; quiet?: boolean }> = [
  { id: 'universe', label: 'Universe' },
  { id: 'import', label: 'Import Centre', shortLabel: 'Import' },
  { id: 'projects', label: 'Projects' },
  { id: 'search', label: 'Search' },
  { id: 'memories', label: 'Memories' },
  { id: 'assistant', label: 'Assistant' },
  { id: 'settings', label: 'Settings', quiet: true },
];

/** Memories sub-views: every V2 feature stays reachable, disclosed progressively. */
export type MemoryView = 'vault' | 'projects' | 'tracker' | 'lab' | 'imports';
export const MEMORY_VIEWS: Array<{ id: MemoryView; label: string }> = [
  { id: 'vault', label: 'Vault' },
  { id: 'projects', label: 'Projects' },
  { id: 'tracker', label: 'Tracker' },
  { id: 'lab', label: 'Lab' },
  { id: 'imports', label: 'Imports' },
];

/** Map legacy V2 section ids (used by existing components) to V3 destinations. */
export function destinationForSection(section: SectionId): Destination {
  switch (section) {
    case 'spatial': return 'universe';
    case 'overview': return 'projects';
    case 'intelligence': return 'assistant';
    case 'settings': return 'settings';
    default: return 'memories'; // vault, projects, lab, tracker, imports
  }
}

export function memoryViewForSection(section: SectionId): MemoryView | null {
  return (MEMORY_VIEWS as Array<{ id: string }>).some((v) => v.id === section)
    ? (section as MemoryView) : null;
}
