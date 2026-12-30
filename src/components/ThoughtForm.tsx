import { useMemo, useState, type FormEvent } from 'react';
import { Sparkles, X } from 'lucide-react';
import { KIND_META, type Thought, type ThoughtKind } from '../types';

export interface ThoughtFormValues {
  title: string;
  body: string;
  kind: ThoughtKind;
  tags: string[];
  intensity: number;
}

interface Props {
  initial: Thought | null;
  existingTags: string[];
  onSave: (values: ThoughtFormValues) => void;
  onCancel: () => void;
}

const INTENSITY_LABELS = ['Faint', 'Quiet', 'Steady', 'Bright', 'Blazing'];

export function ThoughtForm({ initial, existingTags, onSave, onCancel }: Props) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [body, setBody] = useState(initial?.body ?? '');
  const [kind, setKind] = useState<ThoughtKind>(initial?.kind ?? 'idea');
  const [tagsText, setTagsText] = useState(initial?.tags.join(', ') ?? '');
  const [intensity, setIntensity] = useState(initial?.intensity ?? 3);
  const [error, setError] = useState<string | null>(null);

  const parsedTags = useMemo(
    () =>
      [...new Set(tagsText.split(',').map((tag) => tag.trim().toLowerCase()).filter(Boolean))].slice(0, 12),
    [tagsText],
  );
  const suggestions = existingTags
    .filter((tag) => !parsedTags.includes(tag.toLowerCase()))
    .slice(0, 8);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Give this thought a title — it becomes the node label in the universe.');
      return;
    }
    if (cleanTitle.length > 160) {
      setError('Titles are capped at 160 characters so node labels stay readable.');
      return;
    }
    onSave({
      title: cleanTitle,
      body: body.trim(),
      kind,
      tags: parsedTags,
      intensity,
    });
  };

  const addTag = (tag: string) => {
    setTagsText((current) => (current.trim() ? `${current.replace(/,\s*$/, '')}, ${tag}` : tag));
  };

  return (
    <div
      className="animate-fade fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={initial ? 'Edit thought' : 'Create a new thought'}
      onClick={onCancel}
    >
      <form
        onSubmit={submit}
        onClick={(event) => event.stopPropagation()}
        className="glass animate-rise max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl p-6 sm:rounded-3xl imsa-scroll"
      >
        <div className="mb-1 flex items-start justify-between gap-4">
          <div>
            <p className="font-[family-name:var(--font-serif)] text-lg italic text-[#f2c879]">
              {initial ? 'reshape this star' : 'a new star is born'}
            </p>
            <h2 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-tight text-white">
              {initial ? 'Edit thought' : 'New thought'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/12 text-[#aebfdd] transition hover:border-white/40 hover:text-white"
          >
            <X size={17} />
          </button>
        </div>

        <label className="mt-5 block">
          <span className="mb-1.5 block text-xs font-medium tracking-[0.14em] text-[#93a4c4] uppercase">
            Title
          </span>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="e.g. What if notes orbited each other?"
            autoFocus
            maxLength={200}
            className="w-full rounded-2xl border border-white/12 bg-white/[0.04] px-4 py-3 text-[15px] text-white placeholder:text-[#5d6f92] focus:border-[#8ab4ff]/70"
          />
        </label>

        <div className="mt-5">
          <span className="mb-1.5 block text-xs font-medium tracking-[0.14em] text-[#93a4c4] uppercase">
            Kind
          </span>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Thought kind">
            {(Object.keys(KIND_META) as ThoughtKind[]).map((option) => {
              const meta = KIND_META[option];
              const selected = kind === option;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  title={meta.hint}
                  onClick={() => setKind(option)}
                  className="cursor-pointer rounded-full border px-3.5 py-1.5 text-sm transition"
                  style={{
                    color: selected ? '#05070f' : meta.color,
                    borderColor: `${meta.color}${selected ? '' : '66'}`,
                    background: selected ? meta.color : `${meta.color}12`,
                    fontWeight: selected ? 600 : 400,
                  }}
                >
                  {meta.label}
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-xs text-[#5d6f92]">{KIND_META[kind].hint}</p>
        </div>

        <label className="mt-5 block">
          <span className="mb-1.5 block text-xs font-medium tracking-[0.14em] text-[#93a4c4] uppercase">
            Notes
          </span>
          <textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="The substance of the idea. Keywords here power clustering and collisions, so write naturally…"
            rows={5}
            className="w-full resize-y rounded-2xl border border-white/12 bg-white/[0.04] px-4 py-3 text-[15px] leading-relaxed text-white placeholder:text-[#5d6f92] focus:border-[#8ab4ff]/70"
          />
        </label>

        <label className="mt-5 block">
          <span className="mb-1.5 block text-xs font-medium tracking-[0.14em] text-[#93a4c4] uppercase">
            Tags <span className="normal-case text-[#5d6f92]">(comma separated)</span>
          </span>
          <input
            value={tagsText}
            onChange={(event) => setTagsText(event.target.value)}
            placeholder="knowledge, design, himalaya"
            className="w-full rounded-2xl border border-white/12 bg-white/[0.04] px-4 py-3 text-[15px] text-white placeholder:text-[#5d6f92] focus:border-[#8ab4ff]/70"
          />
        </label>
        {suggestions.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-[#5d6f92]">Existing:</span>
            {suggestions.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => addTag(tag)}
                className="cursor-pointer rounded-full border border-white/10 px-2.5 py-0.5 text-[11px] text-[#aebfdd] transition hover:border-[#8ab4ff]/60 hover:text-white"
              >
                #{tag}
              </button>
            ))}
          </div>
        )}

        <div className="mt-6">
          <span className="mb-2 flex items-center justify-between text-xs font-medium tracking-[0.14em] text-[#93a4c4] uppercase">
            Intensity
            <span className="text-sm normal-case tracking-normal text-[#f2c879]">
              {INTENSITY_LABELS[intensity - 1]}
            </span>
          </span>
          <div className="flex items-center gap-2" role="radiogroup" aria-label="Intensity">
            {[1, 2, 3, 4, 5].map((level) => (
              <button
                key={level}
                type="button"
                role="radio"
                aria-checked={intensity === level}
                aria-label={`Intensity ${level}: ${INTENSITY_LABELS[level - 1]}`}
                onClick={() => setIntensity(level)}
                className="flex h-10 flex-1 cursor-pointer items-center justify-center rounded-xl border transition"
                style={{
                  borderColor: level <= intensity ? 'rgba(242,200,121,0.65)' : 'rgba(255,255,255,0.1)',
                  background: level <= intensity ? 'rgba(242,200,121,0.16)' : 'rgba(255,255,255,0.03)',
                }}
              >
                <span
                  className="rounded-full bg-[#f2c879]"
                  style={{
                    width: 5 + level * 2.4,
                    height: 5 + level * 2.4,
                    opacity: level <= intensity ? 1 : 0.25,
                    boxShadow: level <= intensity ? '0 0 12px rgba(242,200,121,0.9)' : 'none',
                  }}
                />
              </button>
            ))}
          </div>
        </div>

        {error && (
          <p role="alert" className="mt-4 rounded-2xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {error}
          </p>
        )}

        <div className="mt-7 flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 cursor-pointer rounded-full border border-white/15 px-5 py-3 text-sm font-medium text-[#c6d4f2] transition hover:border-white/40 hover:text-white"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="flex flex-[2] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#8ab4ff] px-5 py-3 text-sm font-semibold text-[#05070f] transition hover:brightness-110"
          >
            <Sparkles size={16} />
            {initial ? 'Save changes' : 'Place in universe'}
          </button>
        </div>
      </form>
    </div>
  );
}
