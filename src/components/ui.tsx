import type { ReactNode } from 'react';
import { KIND_META, type ThoughtKind } from '../types';

export function KindBadge({ kind }: { kind: ThoughtKind }) {
  const meta = KIND_META[kind];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide"
      style={{
        color: meta.color,
        borderColor: `${meta.color}55`,
        background: `${meta.color}14`,
      }}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ background: meta.color, boxShadow: `0 0 8px ${meta.color}` }}
      />
      {meta.label}
    </span>
  );
}

export function TagChip({
  tag,
  onClick,
  active = false,
}: {
  tag: string;
  onClick?: () => void;
  active?: boolean;
}) {
  const classes = `rounded-full border px-2.5 py-0.5 text-[11px] transition ${
    active
      ? 'border-[#8ab4ff]/70 bg-[#8ab4ff]/20 text-white'
      : 'border-white/12 bg-white/[0.04] text-[#aebfdd] hover:border-[#8ab4ff]/50 hover:text-white'
  }`;
  if (!onClick) return <span className={classes}>#{tag}</span>;
  return (
    <button type="button" onClick={onClick} className={`${classes} cursor-pointer`}>
      #{tag}
    </button>
  );
}

export function IconButton({
  label,
  onClick,
  children,
  active = false,
  danger = false,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  active?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border transition ${
        active
          ? 'border-[#f2c879]/70 bg-[#f2c879]/20 text-[#f2c879]'
          : danger
            ? 'border-white/12 bg-white/[0.04] text-[#ffb3c0] hover:border-rose-400/60 hover:bg-rose-500/15'
            : 'border-white/12 bg-white/[0.04] text-[#c6d4f2] hover:border-[#8ab4ff]/60 hover:bg-[#8ab4ff]/15 hover:text-white'
      }`}
    >
      {children}
    </button>
  );
}

export function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const seconds = Math.max(0, (Date.now() - then) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}
