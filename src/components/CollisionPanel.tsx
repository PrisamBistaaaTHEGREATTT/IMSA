import { Atom, BookmarkPlus, Dices, FlaskConical, TriangleAlert, X } from 'lucide-react';
import type { CollisionIdea, CollisionPair } from '../lib/collision';
import { KindBadge } from './ui';

interface Props {
  pair: CollisionPair | null;
  idea: CollisionIdea | null;
  pairCount: number;
  thoughtCount: number;
  onClose: () => void;
  onNextPair: () => void;
  onRegenerate: () => void;
  onSaveIdea: () => void;
  onSelectThought: (id: string) => void;
}

export function CollisionPanel({
  pair,
  idea,
  pairCount,
  thoughtCount,
  onClose,
  onNextPair,
  onRegenerate,
  onSaveIdea,
  onSelectThought,
}: Props) {
  return (
    <aside
      aria-label="Idea Collision Engine"
      className="glass animate-rise pointer-events-auto flex max-h-full w-full flex-col overflow-hidden rounded-3xl"
    >
      <div className="imsa-scroll overflow-y-auto p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-2 font-[family-name:var(--font-serif)] text-lg text-[#f2c879] italic">
              <Atom size={17} className="text-[#f2c879]" />
              idea collision engine
            </p>
            <h2 className="mt-0.5 font-[family-name:var(--font-display)] text-2xl font-semibold tracking-tight text-white">
              Force two worlds together
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close collision engine"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/12 text-[#aebfdd] transition hover:border-white/40 hover:text-white"
          >
            <X size={15} />
          </button>
        </div>

        {!pair || !idea ? (
          <div className="mt-6 rounded-3xl border border-dashed border-white/15 bg-white/[0.02] px-5 py-8 text-center">
            <Atom size={30} className="mx-auto text-[#5d6f92]" />
            <p className="mt-3 font-[family-name:var(--font-serif)] text-xl text-[#c9d6f2] italic">
              No loose pairs to collide — yet.
            </p>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-[#7d90b5]">
              {thoughtCount < 2
                ? 'The engine needs at least two thoughts. Add another star to your universe and it will start finding sparks.'
                : 'Every loosely related pair is already connected, or your thoughts share no vocabulary at all. Add a thought that bridges two topics, or write richer notes so keywords can meet.'}
            </p>
          </div>
        ) : (
          <>
            <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-stretch gap-2">
              {[pair.a, pair.b].map((thought, index) => (
                <div key={thought.id} className="contents">
                  {index === 1 && (
                    <div className="flex items-center justify-center">
                      <span className="animate-pulse-dot flex h-9 w-9 items-center justify-center rounded-full bg-[#f2c879] font-[family-name:var(--font-display)] text-lg font-bold text-[#05070f]">
                        ×
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => onSelectThought(thought.id)}
                    className="cursor-pointer rounded-2xl border border-white/[0.09] bg-white/[0.03] p-3 text-left transition hover:border-[#8ab4ff]/50"
                  >
                    <KindBadge kind={thought.kind} />
                    <span className="mt-2 block text-sm leading-snug font-medium text-white">
                      {thought.title}
                    </span>
                  </button>
                </div>
              ))}
            </div>

            <p className="mt-3 text-center text-xs text-[#7d90b5]">
              {Math.round(pair.similarity * 100)}% keyword resonance
              {pair.shared.length > 0 && (
                <>
                  {' '}· bridge terms{' '}
                  <span className="text-[#f2c879]">{pair.shared.join(' · ')}</span>
                </>
              )}{' '}
              · {pairCount} loose {pairCount === 1 ? 'pair' : 'pairs'} found
            </p>

            <div key={`${idea.title}-${idea.templateIndex}`} className="animate-fade mt-5">
              <h3 className="font-[family-name:var(--font-serif)] text-[28px] leading-tight text-white italic">
                {idea.title}
              </h3>
              <p className="mt-3 text-[15px] leading-relaxed text-[#c9d6f2]">{idea.concept}</p>

              <div className="mt-5 space-y-3">
                <section className="rounded-2xl border border-[#9fe8c1]/20 bg-[#9fe8c1]/[0.05] px-4 py-3">
                  <h4 className="text-xs font-medium tracking-[0.14em] text-[#9fe8c1] uppercase">
                    Why it might work
                  </h4>
                  <p className="mt-1 text-sm leading-relaxed text-[#d7e6dc]">
                    {idea.whyItMightWork}
                  </p>
                </section>
                <section className="rounded-2xl border border-[#8ab4ff]/25 bg-[#8ab4ff]/[0.06] px-4 py-3">
                  <h4 className="flex items-center gap-1.5 text-xs font-medium tracking-[0.14em] text-[#8ab4ff] uppercase">
                    <FlaskConical size={13} /> First experiment
                  </h4>
                  <p className="mt-1 text-sm leading-relaxed text-[#d5e1fa]">
                    {idea.firstExperiment}
                  </p>
                </section>
                <section className="rounded-2xl border border-[#f2c879]/25 bg-[#f2c879]/[0.05] px-4 py-3">
                  <h4 className="flex items-center gap-1.5 text-xs font-medium tracking-[0.14em] text-[#f2c879] uppercase">
                    <TriangleAlert size={13} /> Watch out
                  </h4>
                  <p className="mt-1 text-sm leading-relaxed text-[#f3e5c3]">{idea.watchOut}</p>
                </section>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-2">
              <button
                type="button"
                onClick={onSaveIdea}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#8ab4ff] px-5 py-3 text-sm font-semibold text-[#05070f] transition hover:brightness-110"
              >
                <BookmarkPlus size={16} />
                Save as new thought + connect both
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onRegenerate}
                  className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-full border border-white/15 px-4 py-2.5 text-sm text-[#c6d4f2] transition hover:border-white/40 hover:text-white"
                >
                  <Dices size={15} />
                  Another angle
                </button>
                <button
                  type="button"
                  onClick={onNextPair}
                  disabled={pairCount < 2}
                  className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-full border border-white/15 px-4 py-2.5 text-sm text-[#c6d4f2] transition enabled:hover:border-white/40 enabled:hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Atom size={15} />
                  Different pair
                </button>
              </div>
              <p className="text-center text-[11px] text-[#5d6f92]">
                Deterministic engine — the same pair always yields the same idea. No AI, no network.
              </p>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
