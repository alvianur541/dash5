import React from 'react';
import { CircleAlert } from 'lucide-react';
import { claimChunkReload, isChunkError, reloadWhenIdle } from '../lib/appUpdate';

interface State { hasError: boolean }

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ErrorBoundary] Render error:', error.message, info.componentStack);
    if (isChunkError(error) && claimChunkReload()) window.location.reload();
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div role="alert" className="vv-fill flex flex-col items-center justify-center gap-4 px-6 text-center bg-[var(--bg-app)] text-[var(--text-primary)]">
        <span className="notice-icon" data-tone="error"><CircleAlert size={16} aria-hidden="true" /></span>
        <p className="text-[17px] font-semibold">Aplikasi berhenti karena ada kesalahan</p>
        <p className="text-[15px] leading-relaxed text-[var(--text-secondary)] max-w-[320px]">Percakapan yang sudah selesai tetap ada di riwayat. Muat ulang untuk melanjutkan.</p>
        <button type="button" onClick={() => window.location.reload()}
          className="h-11 px-6 rounded-full bg-[var(--accent-solid)] text-white text-[15px] font-semibold">
          Muat ulang
        </button>
      </div>
    );
  }
}

interface PartProps { children: React.ReactNode; fallback: React.ReactNode; resetKey?: string | number | boolean }
interface PartState { hasError: boolean; resetKey: PartProps['resetKey'] }

export class PartBoundary extends React.Component<PartProps, PartState> {
  state: PartState = { hasError: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError(): Partial<PartState> {
    return { hasError: true };
  }

  static getDerivedStateFromProps(props: PartProps, state: PartState): Partial<PartState> | null {
    return props.resetKey === state.resetKey ? null : { hasError: false, resetKey: props.resetKey };
  }

  componentDidCatch(error: Error) {
    console.error('[PartBoundary] Render error:', error.message);
    if (isChunkError(error) && claimChunkReload()) reloadWhenIdle();
  }

  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}
