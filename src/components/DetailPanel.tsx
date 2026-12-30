import { useState } from 'react';
import { Crosshair, Link2, Pencil, Trash2, Unlink, X } from 'lucide-react';
import type { Cluster, Link, Thought } from '../types';
import { IconButton, KindBadge, TagChip, timeAgo } from './ui';

export interface ConnectionEntry {
  link: Link;
  other: Thought;
}

export interface SimilarEntry {
  thought: Thought;
  similarity: number;
  shared: string[];
  connected: boolean;
}

interface Props {
  thought: Thought;
  cluster: Cluster | null;
  connections: ConnectionEntry[];
  similar: SimilarEntry[];
  connectMode: boolean;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onFocus: () => void;
  onStartConnect: () => void;
  onCancelConnect: () => void;
  onSelectThought: (id: string) => void;
  onRemoveLink: (linkId: string) => void;
  onQuickConnect: (otherId: string) => void;
  onTagClick: (tag: string) => void;
}

export function DetailPanel({
  thought,
  cluster,
  connections,
  similar,
  connectMode,
  onClose,
  onEdit,
  onDelete,
  onFocus,
  onStartConnect,
  onCancelConnect,
  onSelectThought,
  onRemoveLink,
  onQuickConnect,
  onTagClick,
}: Props) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  return (
    <aside
      aria-label={`Details for ${thought.title}`}
      className="glass animate-rise pointer-events-auto flex max-h-full w-full flex-col overflow-hidden rounded-3xl"
    >
      <div className="imsa-scroll overflow-y-auto p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <KindBadge kind={thought.kind} />
            {cluster && (
              <span
                className="inline-flex items-center gap-1.5 text-[11px] tracking-wide text-[#93a4c4]"
                title="Keyword cluster this thought belongs to"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: cluster.color, boxShadow: `0 0 10px ${cluster.color}` }}
                />
                {cluster.name}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/12 text-[#aebfdd] transition hover:border-white/40 hover:text-white"
          >
            <X size={15} />
          </button>
        </div>

        <h2 className="mt-3 font-[family-name:var(--font-display)] text-[26px] leading-tight font-semibold tracking-tight text-white">
          {thought.title}
        </h2>
        <p className="mt-1 text-xs text-[#5d6f92]">
          Born {timeAgo(thought.createdAt)} · tended {timeAgo(thought.updatedAt)} · intensity{' '}
          {thought.intensity}/5
        </p>

        {thought.body ? (
          <p className="mt-4 text-[15px] leading-relaxed whitespace-pre-wrap text-[#c9d6f2]">
            {thought.body}
          </p>
        ) : (
          <p className="mt-4 font-[family-name:var(--font-serif)] text-[17px] text-[#7d90b5] italic">
            No notes yet — this star is mostly light. Edit it to give it substance.
          </p>
        )}

        {thought.tags.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {thought.tags.map((tag) => (
              <TagChip key={tag} tag={tag} onClick={() => onTagClick(tag)} />
            ))}
          </div>
        )}

        <div className="mt-6 flex items-center gap-2">
          <button
            type="button"
            onClick={connectMode ? onCancelConnect : onStartConnect}
            className={`flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition ${
              connectMode
                ? 'bg-[#f2c879] text-[#05070f] hover:brightness-110'
                : 'bg-[#8ab4ff] text-[#05070f] hover:brightness-110'
            }`}
          >
            <Link2 size={16} />
            {connectMode ? 'Tap a node to connect…' : 'Connect'}
          </button>
          <IconButton label="Focus camera on this thought" onClick={onFocus}>
            <Crosshair size={17} />
          </IconButton>
          <IconButton label="Edit thought" onClick={onEdit}>
            <Pencil size={16} />
          </IconButton>
          <IconButton
            label="Delete thought"
            danger
            onClick={() => setConfirmingDelete((value) => !value)}
          >
            <Trash2 size={16} />
          </IconButton>
        </div>

        {connectMode && (
          <p className="animate-fade mt-3 rounded-2xl border border-[#f2c879]/40 bg-[#f2c879]/10 px-4 py-3 text-sm text-[#f7dfae]">
            Connect mode: click any other node in the universe (or pick from “Resonates with”
            below) to draw a relationship. Click empty space or press Esc to cancel.
          </p>
        )}

        {confirmingDelete && (
          <div className="animate-fade mt-3 rounded-2xl border border-rose-400/40 bg-rose-500/10 px-4 py-3">
            <p className="text-sm text-rose-100">
              Delete “{thought.title}” and its {connections.length}{' '}
              {connections.length === 1 ? 'connection' : 'connections'}? This cannot be undone.
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={onDelete}
                className="flex-1 cursor-pointer rounded-full bg-rose-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-400"
              >
                Delete forever
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                className="flex-1 cursor-pointer rounded-full border border-white/20 px-4 py-2 text-sm text-white transition hover:border-white/50"
              >
                Keep it
              </button>
            </div>
          </div>
        )}

        <section className="mt-7">
          <h3 className="text-xs font-medium tracking-[0.16em] text-[#93a4c4] uppercase">
            Connections · {connections.length}
          </h3>
          {connections.length === 0 ? (
            <p className="mt-2 text-sm text-[#7d90b5]">
              No connections yet. Use Connect, then tap another node.
            </p>
          ) : (
            <ul className="mt-2.5 space-y-1.5">
              {connections.map(({ link, other }) => (
                <li
                  key={link.id}
                  className="group flex items-center gap-2 rounded-2xl border border-white/[0.07] bg-white/[0.03] px-3 py-2 transition hover:border-[#8ab4ff]/40"
                >
                  <button
                    type="button"
                    onClick={() => onSelectThought(other.id)}
                    className="min-w-0 flex-1 cursor-pointer text-left"
                  >
                    <span className="block truncate text-sm font-medium text-white">
                      {other.title}
                    </span>
                    {link.label && (
                      <span className="block truncate text-xs text-[#7d90b5] italic">
                        {link.label}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove connection to ${other.title}`}
                    title="Remove connection"
                    onClick={() => onRemoveLink(link.id)}
                    className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#7d90b5] transition hover:bg-rose-500/15 hover:text-rose-300"
                  >
                    <Unlink size={15} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {similar.length > 0 && (
          <section className="mt-7">
            <h3 className="text-xs font-medium tracking-[0.16em] text-[#93a4c4] uppercase">
              Resonates with
            </h3>
            <p className="mt-1 text-xs text-[#5d6f92]">
              Keyword similarity across your universe.
            </p>
            <ul className="mt-2.5 space-y-1.5">
              {similar.map(({ thought: other, similarity, shared, connected }) => (
                <li
                  key={other.id}
                  className="flex items-center gap-2 rounded-2xl border border-white/[0.07] bg-white/[0.03] px-3 py-2 transition hover:border-[#8ab4ff]/40"
                >
                  <button
                    type="button"
                    onClick={() => onSelectThought(other.id)}
                    className="min-w-0 flex-1 cursor-pointer text-left"
                  >
                    <span className="block truncate text-sm font-medium text-white">
                      {other.title}
                    </span>
                    <span className="block truncate text-xs text-[#7d90b5]">
                      {Math.round(similarity * 100)}% resonance
                      {shared.length > 0 && ` · ${shared.join(', ')}`}
                    </span>
                  </button>
                  {!connected && (
                    <button
                      type="button"
                      aria-label={`Connect to ${other.title}`}
                      title="Connect"
                      onClick={() => onQuickConnect(other.id)}
                      className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/12 text-[#aebfdd] transition hover:border-[#f2c879]/70 hover:text-[#f2c879]"
                    >
                      <Link2 size={14} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </aside>
  );
}
