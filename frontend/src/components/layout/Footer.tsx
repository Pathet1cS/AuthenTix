import Link from 'next/link';

export function Footer() {
  return (
    <footer className="w-full border-t border-white/14 bg-[#07060c]/90 text-[#9d9bb5] mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-8 border-b border-white/14">
          <div className="space-y-2 max-w-md">
            <Link href="/" className="inline-flex items-center gap-2.5">
              <span
                className="w-7 h-7 rounded-[4px] bg-[#d8f658] text-[#07060c] font-display font-extrabold text-base leading-none grid place-items-center"
                aria-hidden="true"
              >
                A
              </span>
              <span className="font-display font-extrabold text-base tracking-[0.04em] uppercase text-[#f7f6fa]">
                AuthenTix
              </span>
            </Link>
            <p className="text-xs text-[#9d9bb5] leading-relaxed">
              ERC-721 live-event ticketing with smart-contract resale price ceilings and 30-second wallet-signed entry QR codes.
            </p>
          </div>

          <nav className="flex flex-wrap items-center gap-x-6 gap-y-2 font-mono text-xs uppercase tracking-[0.06em]" aria-label="Footer Navigation">
            <Link href="/" className="hover:text-[#d8f658] transition-colors">
              Events
            </Link>
            <Link href="/resale" className="hover:text-[#d8f658] transition-colors">
              Resale
            </Link>
            <Link href="/my-tickets" className="hover:text-[#d8f658] transition-colors">
              My Tickets
            </Link>
            <Link href="/organizer/dashboard" className="hover:text-[#d8f658] transition-colors">
              Organizer Studio
            </Link>
            <Link href="/admin/dashboard" className="hover:text-[#d8f658] transition-colors">
              Admin
            </Link>
          </nav>
        </div>

        <div className="pt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 font-mono text-[11px] uppercase tracking-[0.05em] text-[#9d9bb5]">
          <p>© {new Date().getFullYear()} AuthenTix Protocol · ERC-721 Event Ticketing</p>
          <span className="inline-flex items-center gap-2 text-[#d4d2e3]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#4ade80]" aria-hidden="true" />
            On-Chain Cap &amp; Gate Verification
          </span>
        </div>
      </div>
    </footer>
  );
}
