import { Component, type ErrorInfo, type ReactNode } from 'react';
import { STORAGE_KEY } from '../lib/storage';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** Last-resort boundary: never leave the user staring at a blank void. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('IMSA crashed:', error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex h-full items-center justify-center bg-[#05070f] p-6">
        <div className="glass max-w-md rounded-3xl p-8 text-center">
          <p className="font-[family-name:var(--font-serif)] text-xl text-[#f2c879] italic">
            a star went supernova
          </p>
          <h1 className="mt-1 font-[family-name:var(--font-display)] text-2xl font-semibold text-white">
            IMSA hit an unexpected error
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[#93a4c4]">
            {this.state.error.message || 'Something broke while rendering your universe.'} Your
            saved thoughts are stored separately and should be safe.
          </p>
          <div className="mt-6 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="cursor-pointer rounded-full bg-[#8ab4ff] px-5 py-3 text-sm font-semibold text-[#05070f] transition hover:brightness-110"
            >
              Reload IMSA
            </button>
            <button
              type="button"
              onClick={() => {
                try {
                  window.localStorage.removeItem(STORAGE_KEY);
                } catch {
                  /* storage may be unavailable; reload still helps */
                }
                window.location.reload();
              }}
              className="cursor-pointer rounded-full border border-rose-400/50 px-5 py-3 text-sm text-rose-200 transition hover:bg-rose-500/10"
            >
              Reset saved data and reload
            </button>
          </div>
        </div>
      </div>
    );
  }
}
