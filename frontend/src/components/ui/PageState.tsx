'use client';

import { AlertTriangle, Loader2, Lock, RefreshCw } from 'lucide-react';
import { WalletButton } from '@/components/auth/WalletButton';

const box =
  'flex flex-col items-center justify-center text-center gap-4 p-10 rounded-[2px] bg-[#100e1b] border border-white/14';

export function LoadingState({ label = 'Loading on-chain data...' }: { label?: string }) {
  return (
    <div className={box} role="status" aria-live="polite">
      <Loader2 className="w-7 h-7 text-[#d8f658] animate-spin" aria-hidden="true" />
      <p className="font-mono text-xs uppercase tracking-[0.06em] text-[#d4d2e3]">{label}</p>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className={`${box} border-[#f87171]/50`} role="alert">
      <AlertTriangle className="w-7 h-7 text-[#f87171]" aria-hidden="true" />
      <div>
        <h3 className="font-display text-base font-extrabold uppercase text-[#f7f6fa]">Could not load data</h3>
        <p className="text-sm text-[#d4d2e3] mt-1 max-w-md">{message}</p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c] transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          Retry
        </button>
      )}
    </div>
  );
}

export function SignInRequired({ message = 'Sign in with your wallet to continue.' }: { message?: string }) {
  return (
    <div className={box}>
      <Lock className="w-7 h-7 text-[#d8f658]" aria-hidden="true" />
      <div>
        <h3 className="font-display text-base font-extrabold uppercase text-[#f7f6fa]">Sign in required</h3>
        <p className="text-sm text-[#d4d2e3] mt-1 max-w-md">{message}</p>
      </div>
      <WalletButton />
    </div>
  );
}

export function RoleRequired({ roles }: { roles: string }) {
  return (
    <div className={`${box} border-[#fbbf24]/45`}>
      <Lock className="w-7 h-7 text-[#fbbf24]" aria-hidden="true" />
      <div>
        <h3 className="font-display text-base font-extrabold uppercase text-[#f7f6fa]">Access restricted</h3>
        <p className="text-sm text-[#d4d2e3] mt-1 max-w-md">
          This page is only available to {roles} accounts.
        </p>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  message,
  children,
}: {
  title: string;
  message: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={box}>
      <div>
        <h3 className="font-display text-base font-extrabold uppercase text-[#f7f6fa]">{title}</h3>
        <p className="text-sm text-[#d4d2e3] mt-1 max-w-md">{message}</p>
      </div>
      {children}
    </div>
  );
}

/** Poster with a geometric departure-board fallback when the event has no poster. */
export function Poster({ src, alt, className }: { src: string; alt: string; className?: string }) {
  if (!src) {
    return (
      <div
        className={`${className ?? ''} bg-[#0b0915] bg-[linear-gradient(135deg,rgba(78,49,159,0.45)_0%,rgba(16,14,27,0.95)_60%,rgba(13,53,63,0.45)_100%)]`}
        role="img"
        aria-label={alt}
      />
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={className} />;
}
