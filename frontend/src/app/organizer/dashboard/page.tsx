'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Plus,
  QrCode,
  DollarSign,
  Ticket,
  UserCheck,
  Calendar,
  ChevronRight,
  Layers,
  RefreshCw,
  Eye,
  Search,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Card, CardContent } from '@/components/ui/Card';
import { useAuth } from '@/components/auth/AuthProvider';
import { EmptyState, ErrorState, LoadingState, Poster, RoleRequired, SignInRequired } from '@/components/ui/PageState';
import { getOrganizerAnalytics } from '@/lib/api/endpoints';
import type { EventStatus } from '@/lib/api/types';
import { useApiData } from '@/lib/useApiData';
import { formatDate, formatDateTime, formatEth, ipfsToHttp, shortAddress } from '@/lib/format';

type Filter = 'ALL' | 'LIVE' | 'DRAFT' | 'COMPLETED';

const STATUS_BADGE: Record<EventStatus, { label: string; variant: BadgeVariant; filter: Filter }> = {
  active: { label: 'LIVE', variant: 'success', filter: 'LIVE' },
  soldout: { label: 'SOLD OUT', variant: 'warning', filter: 'LIVE' },
  draft: { label: 'DRAFT', variant: 'neutral', filter: 'DRAFT' },
  ended: { label: 'ENDED', variant: 'info', filter: 'COMPLETED' },
  cancelled: { label: 'CANCELLED', variant: 'danger', filter: 'COMPLETED' },
};

const pct = (rate: number) => `${(rate * 100).toFixed(1)}%`;

export default function OrganizerDashboardPage() {
  const { session, status } = useAuth();
  const allowed = session?.role === 'organizer' || session?.role === 'admin';
  const [selectedFilter, setSelectedFilter] = useState<Filter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const { data, error, loading, reload } = useApiData(
    (signal) => getOrganizerAnalytics(session?.token, signal),
    [session?.token],
    Boolean(session && allowed)
  );

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (data?.events ?? []).filter((evt) => {
      const matchesFilter = selectedFilter === 'ALL' || STATUS_BADGE[evt.status]?.filter === selectedFilter;
      return matchesFilter && (q === '' || evt.name.toLowerCase().includes(q));
    });
  }, [data, selectedFilter, searchQuery]);

  const capacity = (data?.events ?? []).reduce((sum, e) => sum + e.totalCapacity, 0);
  const counts = (data?.events ?? []).reduce(
    (acc, e) => ({
      ...acc,
      [STATUS_BADGE[e.status]?.filter ?? 'ALL']: (acc[STATUS_BADGE[e.status]?.filter ?? 'ALL'] ?? 0) + 1,
    }),
    {} as Partial<Record<Filter, number>>
  );

  let body: React.ReactNode;
  if (!session) {
    body =
      status === 'signing-in' ? (
        <LoadingState label="Signing in..." />
      ) : (
        <SignInRequired message="Sign in with an organizer account to manage your events." />
      );
  } else if (!allowed) {
    body = <RoleRequired roles="organizer or admin" />;
  } else if (loading && !data) {
    body = <LoadingState label="Loading organizer analytics..." />;
  } else if (error || !data) {
    body = <ErrorState message={error ?? 'No data'} onRetry={reload} />;
  } else {
    const { totals } = data;
    body = (
      <>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Primary Revenue"
            icon={<DollarSign className="w-4 h-4" aria-hidden="true" />}
            accent="lime"
            value={`${formatEth(totals.revenue)} ETH`}
            sub="Face value x tickets sold"
          />
          <StatCard
            label="Tickets Sold"
            icon={<Ticket className="w-4 h-4" aria-hidden="true" />}
            accent="cyan"
            value={
              <>
                {totals.ticketsSold.toLocaleString()}{' '}
                <span className="text-sm text-[#9d9bb5] font-normal">/ {capacity.toLocaleString()}</span>
              </>
            }
            sub={capacity ? `${pct(totals.ticketsSold / capacity)} of capacity` : 'No capacity yet'}
          />
          <StatCard
            label="Gate Attendance"
            icon={<UserCheck className="w-4 h-4" aria-hidden="true" />}
            accent="green"
            value={pct(totals.attendanceRate)}
            sub={`${totals.checkedIn.toLocaleString()} scanned at gate`}
          />
          <StatCard
            label="Total Events"
            icon={<Calendar className="w-4 h-4" aria-hidden="true" />}
            accent="neutral"
            value={`${totals.events} Event${totals.events === 1 ? '' : 's'}`}
            sub={`${counts.LIVE ?? 0} Live · ${counts.DRAFT ?? 0} Draft · ${counts.COMPLETED ?? 0} Done`}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Events Board */}
          <div className="lg:col-span-2">
            <div className="board-panel p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-lg font-extrabold uppercase text-[#f7f6fa] flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#d8f658]" aria-hidden="true" /> Your Events
                  </h2>
                  <p className="text-xs text-[#9d9bb5] mt-0.5">Primary sales, quota, and check-ins per event.</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                  {(['ALL', 'LIVE', 'DRAFT', 'COMPLETED'] as const).map((tab) => (
                    <button
                      type="button"
                      key={tab}
                      aria-pressed={selectedFilter === tab}
                      onClick={() => setSelectedFilter(tab)}
                      className={`min-h-[34px] px-3 rounded-[2px] border uppercase tracking-[0.06em] transition-colors ${
                        selectedFilter === tab
                          ? 'bg-[#d8f658] text-[#07060c] border-[#d8f658] font-semibold'
                          : 'bg-[#07060c] text-[#d4d2e3] border-white/14 hover:border-white/30'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative">
                <label htmlFor="organizer-search" className="sr-only">
                  Search your events
                </label>
                <Search className="w-4 h-4 text-[#9d9bb5] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="organizer-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search your events..."
                  className="w-full h-10 pl-9 pr-3 rounded-[2px] bg-[#07060c] border border-white/14 text-xs text-[#f7f6fa] placeholder-[#9d9bb5] focus:outline-none focus:border-[#d8f658]"
                />
              </div>

              {filteredEvents.length === 0 ? (
                <EmptyState
                  title={data.events.length ? 'No matching events' : 'No events yet'}
                  message={data.events.length ? 'Try another filter or search term.' : 'Create your first event to start selling ERC-721 tickets.'}
                />
              ) : (
                <div className="divide-y divide-white/14 border border-white/14 rounded-[2px] bg-[#07060c]">
                  {filteredEvents.map((evt) => {
                    const badge = STATUS_BADGE[evt.status];
                    const salesPercent = evt.totalCapacity ? Math.round((evt.ticketsSold / evt.totalCapacity) * 100) : 0;
                    return (
                      <div
                        key={evt.id}
                        className="p-4 hover:bg-[#171426] transition-colors flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                      >
                        <div className="flex items-center gap-3.5 min-w-0 w-full sm:w-auto">
                          <div className="relative w-14 h-14 rounded-[2px] overflow-hidden shrink-0 border border-white/14 bg-[#100e1b]">
                            <Poster src={ipfsToHttp(evt.posterCID)} alt={evt.name} className="w-full h-full object-cover" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              {badge && (
                                <Badge variant={badge.variant} showDot={evt.status === 'active'} className="text-[10px]">
                                  {badge.label}
                                </Badge>
                              )}
                              <span className="text-[11px] text-[#9d9bb5] font-mono tabular-nums">
                                {pct(evt.attendanceRate)} checked in
                              </span>
                            </div>
                            <h3 className="text-sm font-semibold text-[#f7f6fa] truncate">{evt.name}</h3>
                            <p className="text-xs text-[#9d9bb5] font-mono mt-0.5">{formatDate(evt.eventDate)}</p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-5 w-full sm:w-auto border-t sm:border-t-0 border-white/14 pt-3 sm:pt-0">
                          <div className="text-right min-w-[116px]">
                            <div className="text-xs font-mono text-[#f7f6fa] font-semibold tabular-nums">
                              {evt.ticketsSold} / {evt.totalCapacity}{' '}
                              <span className="text-[#9d9bb5] text-[10px]">({salesPercent}%)</span>
                            </div>
                            <div className="w-24 bg-[#100e1b] border border-white/10 h-1.5 overflow-hidden mt-1 ml-auto">
                              <div className="bg-[#d8f658] h-full" style={{ width: `${Math.min(100, salesPercent)}%` }} />
                            </div>
                            <p className="text-[11px] font-mono text-[#d8f658] font-semibold tabular-nums mt-1">
                              {formatEth(evt.revenue)} ETH
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Link href={`/events/${evt.id}`}>
                              <Button variant="ghost" size="sm" icon={<Eye className="w-3.5 h-3.5" />}>
                                View
                              </Button>
                            </Link>
                            <Link href={`/organizer/scanner?event=${evt.id}`}>
                              <Button variant="outline" size="sm" icon={<QrCode className="w-3.5 h-3.5" />}>
                                Scan
                              </Button>
                            </Link>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Recent Check-Ins */}
          <div>
            <div className="board-panel p-6 space-y-5">
              <div className="flex items-center justify-between border-b border-white/14 pb-4">
                <div>
                  <h2 className="font-display text-base font-extrabold uppercase text-[#f7f6fa] flex items-center gap-2">
                    <QrCode className="w-4 h-4 text-[#43cae8]" aria-hidden="true" /> Recent Gate Scans
                  </h2>
                  <p className="text-[11px] text-[#9d9bb5] mt-0.5">Latest verified entries</p>
                </div>
                <button
                  type="button"
                  onClick={reload}
                  className="w-9 h-9 rounded-[2px] border border-white/14 text-[#d4d2e3] hover:text-[#d8f658] hover:border-[#d8f658] inline-flex items-center justify-center transition-colors"
                  aria-label="Refresh gate scans"
                >
                  <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                </button>
              </div>

              {data.recentCheckIns.length === 0 ? (
                <p className="font-mono text-xs text-[#9d9bb5]">No check-ins recorded yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {data.recentCheckIns.map((chk) => (
                    <div
                      key={chk.tokenId}
                      className="bg-[#07060c] border border-white/14 rounded-[2px] p-3.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono font-semibold text-[#d8f658]">#{chk.tokenId}</span>
                          <Badge variant="success" className="text-[10px]">
                            VERIFIED
                          </Badge>
                        </div>
                        <span className="text-[11px] text-[#9d9bb5] font-mono">{formatDateTime(chk.usedAt)}</span>
                      </div>
                      <p className="text-xs font-semibold text-[#f7f6fa] truncate">{chk.eventName}</p>
                      <div className="text-[11px] text-[#9d9bb5] font-mono pt-1.5 border-t border-white/10">
                        {shortAddress(chk.wallet)}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-1">
                <Link
                  href="/organizer/scanner"
                  className="font-mono text-xs uppercase tracking-[0.06em] text-[#d8f658] hover:underline inline-flex items-center gap-1 font-semibold"
                >
                  Launch Gate Scanner <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="min-h-screen pb-20 pt-8 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto space-y-8">
      <div className="board-panel-strong p-6 sm:p-8 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
        <div>
          <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#d8f658] block mb-1.5">
            Organizer Studio
          </span>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold uppercase text-[#f7f6fa] tracking-tight">
            Event Management &amp; Analytics
          </h1>
          <p className="text-[#d4d2e3] text-sm mt-1 max-w-2xl">
            Track primary sales, gate attendance, and quota for every event you run.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <Link href="/organizer/scanner">
            <Button variant="outline" size="md" icon={<QrCode className="w-4 h-4" />}>
              Gate Scanner
            </Button>
          </Link>
          <Link href="/organizer/events/new">
            <Button variant="primary" size="md" icon={<Plus className="w-4 h-4" />}>
              Create Event
            </Button>
          </Link>
        </div>
      </div>
      {body}
    </div>
  );
}

const ACCENTS = {
  lime: 'bg-[#d8f658]/15 border-[#d8f658]/40 text-[#d8f658]',
  cyan: 'bg-[#43cae8]/15 border-[#43cae8]/40 text-[#43cae8]',
  green: 'bg-[#4ade80]/15 border-[#4ade80]/40 text-[#4ade80]',
  neutral: 'bg-[#07060c] border-white/20 text-[#d4d2e3]',
};

function StatCard({
  label,
  icon,
  accent,
  value,
  sub,
}: {
  label: string;
  icon: React.ReactNode;
  accent: keyof typeof ACCENTS;
  value: React.ReactNode;
  sub: string;
}) {
  return (
    <Card className="p-5">
      <CardContent>
        <div className="flex items-center justify-between">
          <span className="font-mono text-[11px] font-semibold text-[#9d9bb5] uppercase tracking-[0.06em]">{label}</span>
          <div className={`w-8 h-8 rounded-[2px] border flex items-center justify-center ${ACCENTS[accent]}`}>{icon}</div>
        </div>
        <div className="mt-3">
          <p className="text-2xl font-semibold text-[#f7f6fa] font-mono tabular-nums">{value}</p>
          <p className="text-xs text-[#9d9bb5] font-mono mt-1">{sub}</p>
        </div>
      </CardContent>
    </Card>
  );
}
