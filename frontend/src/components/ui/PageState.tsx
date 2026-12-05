'use client';

import { AlertTriangle, Loader2, Lock, RefreshCw } from 'lucide-react';
import { WalletButton } from '@/components/auth/WalletButton';

const box =
  'flex flex-col items-center justify-center text-center gap-4 p-10 rounded-3xl bg-[#0B0F17] border border-gray-800/80';

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className={box}>
      <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" />
      <p className="text-sm text-gray-400">{label}</p>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className={`${box} border-rose-500/30`}>
      <AlertTriangle className="w-8 h-8 text-rose-400" />
      <div>
        <h3 className="text-base font-bold text-white">Could not load data</h3>
        <p className="text-sm text-gray-400 mt-1 max-w-md">{message}</p>
      </div>
      {onRetry && (
        <button
          onClick={onRetry}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-gray-900 hover:bg-gray-800 text-gray-200 border border-gray-700"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Try again
        </button>
      )}
    </div>
  );
}

export function SignInRequired({ message = 'Sign in to continue.' }: { message?: string }) {
  return (
    <div className={box}>
      <Lock className="w-8 h-8 text-emerald-400" />
      <div>
        <h3 className="text-base font-bold text-white">Sign in required</h3>
        <p className="text-sm text-gray-400 mt-1 max-w-md">{message}</p>
      </div>
      <WalletButton />
    </div>
  );
}

export function RoleRequired({ roles }: { roles: string }) {
  return (
    <div className={box}>
      <Lock className="w-8 h-8 text-amber-400" />
      <div>
        <h3 className="text-base font-bold text-white">Access restricted</h3>
        <p className="text-sm text-gray-400 mt-1 max-w-md">
          This page is only available to {roles} accounts.
        </p>
      </div>
    </div>
  );
}

export function EmptyState({ title, message, children }: { title: string; message: string; children?: React.ReactNode }) {
  return (
    <div className={box}>
      <div>
        <h3 className="text-base font-bold text-white">{title}</h3>
        <p className="text-sm text-gray-400 mt-1 max-w-md">{message}</p>
      </div>
      {children}
    </div>
  );
}

/** Poster with a gradient fallback when the event has no poster or IPFS is slow. */
export function Poster({ src, alt, className }: { src: string; alt: string; className?: string }) {
  if (!src) {
    return (
      <div
        className={`${className ?? ''} bg-gradient-to-br from-emerald-900/60 via-gray-900 to-cyan-900/60`}
        aria-label={alt}
      />
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={className} />;
}
