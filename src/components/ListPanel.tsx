import { SearchX, X } from 'lucide-react';
import { KIND_META, type Cluster, type Thought, type ThoughtKind } from '../types';
import { KindBadge, timeAgo } from './ui';

interface Props {
  thoughts: Thought[];
  totalCount: number;
  clusterById: Map<string, Cluster>;
  selectedId: string | null;
  kindFilter: ThoughtKind | 'all';
  onKindFilter: (kind: ThoughtKind | 'all') => void;
  onSelect: (id: string) => void;
  onClose: () => void;
  onCreate: () => void;
  hasFilters: boolean;
  onClearFilters: () => void;
}

export function ListPanel({
  thoughts,
  totalCount,
  clusterById,
  selectedId,
  kindFilter,
  onKindFilter,
  onSelect,
  onClose,
  onCreate,
  hasFilters,
  onClearFilters,
}: Props) {
  return (
    <aside
      aria-label="All thoughts"
      className="glass animate-rise pointer-events-auto flex max-h-full w-full flex-col overflow-hidden rounded-3xl"
    >
      <div className="flex items-start justify-between gap-3 p-5 pb-3 sm:p-6 sm:pb-3">
        <div>
          <p className="font-[family-name:var(--font-serif)] text-lg text-[#f2c879] italic">
            the catalogue
          </p>
          <h2 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-tight text-white">
            {thoughts.length} of {totalCount} {totalCount === 1 ? 'thought' : 'thoughts'}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close list"
          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/12 text-[#aebfdd] transition hover:border-white/40 hover:text-white"
        >
          <X size={15} />
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5 px-5 pb-3 sm:px-6" role="group" aria-label="Filter by kind">
        <button
          type="button"
          onClick={() => onKindFilter('all')}
          className={`cursor-pointer rounded-full border px-3 py-1 text-xs transition ${
            kindFilter === 'all'
              ? 'border-white bg-white font-semibold text-[#05070f]'
              : 'border-white/15 text-[#aebfdd] hover:border-white/40 hover:text-white'
          }`}
        >
          All
        </button>
        {(Object.keys(KIND_META) as ThoughtKind[]).map((kind) => {
          const meta = KIND_META[kind];
          const active = kindFilter === kind;
          return (
            <button
              key={kind}
              type="button"
              onClick={() => onKindFilter(active ? 'all' : kind)}
              className="cursor-pointer rounded-full border px-3 py-1 text-xs transition"
              style={{
                color: active ? '#05070f' : meta.color,
                borderColor: `${meta.color}77`,
                background: active ? meta.color : `${meta.color}10`,
                fontWeight: active ? 600 : 400,
              }}
            >
              {meta.plural}
            </button>
          );
        })}
      </div>

      <div className="imsa-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-4 sm:px-4">
        {thoughts.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-white/15 bg-white/[0.02] px-5 py-10 text-center">
            <SearchX size={28} className="mx-auto text-[#5d6f92]" />
            <p className="mt-3 font-[family-name:var(--font-serif)] text-xl text-[#c9d6f2] italic">
              Nothing in this part of space.
            </p>
            <p className="mx-auto mt-2 max-w-xs text-sm text-[#7d90b5]">
              {totalCount === 0
                ? 'Your universe is empty. Create the first thought and watch it take its place.'
                : 'No thoughts match the current search and filters.'}
            </p>
            <div className="mt-5 flex justify-center gap-2">
              {hasFilters && totalCount > 0 && (
                <button
                  type="button"
                  onClick={onClearFilters}
                  className="cursor-pointer rounded-full border border-white/20 px-4 py-2 text-sm text-white transition hover:border-white/50"
                >
                  Clear filters
                </button>
              )}
              <button
                type="button"
                onClick={onCreate}
                className="cursor-pointer rounded-full bg-[#8ab4ff] px-4 py-2 text-sm font-semibold text-[#05070f] transition hover:brightness-110"
              >
                New thought
              </button>
            </div>
          </div>
        ) : (
          <ul className="space-y-1.5">
            {thoughts.map((thought) => {
              const cluster = clusterById.get(thought.id);
              const selected = thought.id === selectedId;
              return (
                <li key={thought.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(thought.id)}
                    aria-current={selected || undefined}
                    className={`w-full cursor-pointer rounded-2xl border px-4 py-3 text-left transition ${
                      selected
                        ? 'border-[#8ab4ff]/70 bg-[#8ab4ff]/12'
                        : 'border-white/[0.07] bg-white/[0.03] hover:border-[#8ab4ff]/40 hover:bg-white/[0.05]'
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <KindBadge kind={thought.kind} />
                      <span className="flex items-center gap-2 text-[11px] text-[#5d6f92]">
                        {cluster && (
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{
                              background: cluster.color,
                              boxShadow: `0 0 8px ${cluster.color}`,
                            }}
                            title={cluster.name}
                          />
                        )}
                        {timeAgo(thought.updatedAt)}
                      </span>
                    </span>
                    <span className="mt-1.5 block text-[15px] leading-snug font-medium text-white">
                      {thought.title}
                    </span>
                    {thought.body && (
                      <span className="mt-1 line-clamp-2 block text-[13px] leading-relaxed text-[#93a4c4]">
                        {thought.body}
                      </span>
                    )}
                    {thought.tags.length > 0 && (
                      <span className="mt-2 block text-[11px] text-[#5d6f92]">
                        {thought.tags.map((tag) => `#${tag}`).join('  ')}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
