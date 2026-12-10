'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, X } from 'lucide-react';
import { useAuth } from '@/components/auth/AuthProvider';
import { WalletButton } from '@/components/auth/WalletButton';
import type { Role } from '@/lib/auth/session';

interface NavItem {
  name: string;
  href: string;
  roles?: readonly Role[];
}

const navItems: readonly NavItem[] = [
  { name: 'Events', href: '/' },
  { name: 'Resale', href: '/resale' },
  { name: 'My Tickets', href: '/my-tickets', roles: ['buyer', 'organizer', 'admin'] },
  { name: 'Organizer Studio', href: '/organizer/dashboard', roles: ['organizer', 'admin'] },
  { name: 'Admin', href: '/admin/dashboard', roles: ['admin'] },
];

export function Navbar() {
  const pathname = usePathname();
  const { session } = useAuth();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const visibleNavItems = navItems.filter(
    (item) => !item.roles || (session !== null && item.roles.includes(session.role))
  );

  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobileMenuOpen]);

  return (
    <header className="sticky top-0 z-50 w-full h-16 border-b border-white/14 bg-[#07060c]/90 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-full">
        <div className="flex items-center justify-between h-full gap-4">
          {/* Square Acid-Lime Monogram + Wordmark */}
          <Link href="/" className="inline-flex items-center gap-3 shrink-0">
            <span
              className="w-8 h-8 rounded-[4px] bg-[#d8f658] text-[#07060c] font-display font-extrabold text-xl leading-none grid place-items-center"
              aria-hidden="true"
            >
              A
            </span>
            <span className="font-display font-extrabold text-lg tracking-[0.04em] uppercase text-[#f7f6fa]">
              AuthenTix
            </span>
            <span className="hidden 2xl:inline-block font-mono text-[11px] uppercase tracking-[0.08em] text-[#9d9bb5] pl-3 border-l border-white/14 whitespace-nowrap">
              Live Ticketing · ERC-721
            </span>
          </Link>

          {/* Desktop Navigation Links */}
          <nav className="hidden lg:flex items-center gap-1 h-full" aria-label="Primary Navigation">
            {visibleNavItems.map((item) => {
              const isActive =
                item.href === '/'
                  ? pathname === '/'
                  : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative h-full inline-flex items-center px-2.5 xl:px-3.5 font-mono text-xs uppercase tracking-[0.06em] whitespace-nowrap transition-colors duration-150 ${
                    isActive
                      ? 'text-[#f7f6fa] font-semibold'
                      : 'text-[#9d9bb5] hover:text-[#f7f6fa]'
                  }`}
                >
                  <span>{item.name}</span>
                  {isActive && (
                    <span
                      className="absolute left-2.5 right-2.5 xl:left-3.5 xl:right-3.5 bottom-0 h-[2px] bg-[#d8f658]"
                      aria-hidden="true"
                    />
                  )}
                </Link>
              );
            })}
          </nav>

          {/* Right Action Controls */}
          <div className="hidden sm:flex items-center gap-3 shrink-0">
            <WalletButton />
          </div>

          {/* Mobile Menu Toggle Button */}
          <div className="flex lg:hidden items-center">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen((open) => !open)}
              aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={isMobileMenuOpen}
              className="w-11 h-11 rounded-[2px] bg-[#100e1b] border border-white/14 text-[#f7f6fa] hover:border-[#d8f658] hover:text-[#d8f658] inline-flex items-center justify-center transition-colors"
            >
              {isMobileMenuOpen ? (
                <X className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Menu className="w-5 h-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Drawer Menu */}
      {isMobileMenuOpen && (
        <div className="lg:hidden border-b border-white/20 bg-[#100e1b] px-4 pt-3 pb-6 space-y-4">
          <nav className="flex flex-col gap-1.5" aria-label="Mobile Navigation">
            {visibleNavItems.map((item) => {
              const isActive =
                item.href === '/'
                  ? pathname === '/'
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setIsMobileMenuOpen(false)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`min-h-[44px] px-3.5 rounded-[2px] border font-mono text-xs uppercase tracking-[0.06em] flex items-center transition-colors ${
                    isActive
                      ? 'bg-[#d8f658] text-[#07060c] border-[#d8f658] font-semibold'
                      : 'bg-[#07060c] text-[#d4d2e3] border-white/14 hover:border-[#d8f658] hover:text-[#d8f658]'
                  }`}
                >
                  {item.name}
                </Link>
              );
            })}
          </nav>

          <div className="pt-3 border-t border-white/14 sm:hidden">
            <WalletButton />
          </div>
        </div>
      )}
    </header>
  );
}
