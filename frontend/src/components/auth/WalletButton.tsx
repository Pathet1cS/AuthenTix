'use client';

import { ConnectButton } from 'thirdweb/react';
import { Shield, Store, User } from 'lucide-react';
import { chain, client, wallets } from '@/lib/thirdweb';
import type { Role } from '@/lib/auth/session';
import { useAuth } from './AuthProvider';

const rolesConfig: Record<Role, { label: string; icon: typeof User; color: string }> = {
  buyer: { label: 'Buyer', icon: User, color: 'text-[#d8f658] bg-[#100e1b] border-[#d8f658]/45' },
  organizer: { label: 'Organizer', icon: Store, color: 'text-[#43cae8] bg-[#100e1b] border-[#43cae8]/45' },
  admin: { label: 'Admin', icon: Shield, color: 'text-[#fbbf24] bg-[#100e1b] border-[#fbbf24]/45' },
};

export function WalletButton() {
  const { session, status, error, logout } = useAuth();
  const role = session ? rolesConfig[session.role] : null;

  return (
    <div className="flex flex-nowrap items-center gap-2 shrink-0">
      {role && (
        <span
          className={`inline-flex items-center gap-1.5 h-9 px-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] rounded-[2px] border whitespace-nowrap shrink-0 ${role.color}`}
        >
          <role.icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {role.label}
        </span>
      )}
      {status === 'signing-in' && (
        <span className="font-mono text-[11px] uppercase tracking-[0.05em] text-[#9d9bb5] whitespace-nowrap">Signing in...</span>
      )}
      {error && (
        <span role="alert" className="font-mono text-xs text-[#f87171] whitespace-nowrap">
          {error}
        </span>
      )}
      <ConnectButton
        client={client}
        chain={chain}
        wallets={wallets}
        theme="dark"
        connectButton={{
          label: 'Sign In',
          style: {
            backgroundColor: '#d8f658',
            color: '#07060c',
            borderRadius: '2px',
            fontFamily: 'var(--font-ibm-plex-mono), monospace',
            fontSize: '12px',
            fontWeight: 600,
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
            height: '36px',
            minHeight: '36px',
            padding: '0 14px',
          },
        }}
        detailsButton={{
          style: {
            backgroundColor: '#100e1b',
            color: '#f7f6fa',
            border: '1px solid rgba(255, 255, 255, 0.22)',
            borderRadius: '2px',
            fontFamily: 'var(--font-ibm-plex-mono), monospace',
            height: '38px',
            minHeight: '38px',
            padding: '0 10px',
            fontSize: '12px',
          },
        }}
        onDisconnect={logout}
      />
    </div>
  );
}
