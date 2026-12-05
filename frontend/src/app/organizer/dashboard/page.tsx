'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  Plus,
  QrCode,
  DollarSign,
  Ticket,
  UserCheck,
  Calendar,
  ChevronRight,
  Sparkles,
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
  ended: { label: 'ENDED', variant: 'web3', filter: 'COMPLETED' },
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
    (acc, e) => ({ ...acc, [STATUS_BADGE[e.status]?.filter ?? 'ALL']: (acc[STATUS_BADGE[e.status]?.filter ?? 'ALL'] ?? 0) + 1 }),
    {} as Partial<Record<Filter, number>>
  );

  let body: React.ReactNode;
  if (!session) {
    body =
      status === 'signing-in' ? (
        <LoadingState label="Signing in…" />
      ) : (
        <SignInRequired message="Sign in with an organizer account to manage your events." />
      );
  } else if (!allowed) {
    body = <RoleRequired roles="organizer or admin" />;
  } else if (loading && !data) {
    body = <LoadingState label="Loading analytics…" />;
  } else if (error || !data) {
    body = <ErrorState message={error ?? 'No data'} onRetry={reload} />;
  } else {
    const { totals } = data;
    body = (
      <>
        {/* Analytics Stat Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <StatCard
            label="Primary Revenue"
            icon={<DollarSign className="w-4 h-4" />}
            accent="emerald"
            value={`${formatEth(totals.revenue)} ETH`}
            sub="Face value × tickets sold"
          />
          <StatCard
            label="Tickets Sold"
            icon={<Ticket className="w-4 h-4" />}
            accent="teal"
            value={
              <>
                {totals.ticketsSold.toLocaleString()}{' '}
                <span className="text-sm text-gray-500 font-normal">/ {capacity.toLocaleString()}</span>
              </>
            }
            sub={capacity ? `${pct(totals.ticketsSold / capacity)} of capacity` : 'No capacity yet'}
          />
          <StatCard
            label="Gate Attendance Rate"
            icon={<UserCheck className="w-4 h-4" />}
            accent="cyan"
            value={pct(totals.attendanceRate)}
            sub={`${totals.checkedIn.toLocaleString()} scanned at gate`}
          />
          <StatCard
            label="Total Events"
            icon={<Calendar className="w-4 h-4" />}
            accent="violet"
            value={`${totals.events} Event${totals.events === 1 ? '' : 's'}`}
            sub={`${counts.LIVE ?? 0} Live • ${counts.DRAFT ?? 0} Draft • ${counts.COMPLETED ?? 0} Done`}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Events */}
          <div className="lg:col-span-2 space-y-6">
            <div className="bg-[#0B0F17]/90 border border-gray-800 rounded-3xl p-6 shadow-xl space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-white flex items-center gap-2">
                    <Layers className="w-5 h-5 text-emerald-400" /> Your Events
                  </h2>
                  <p className="text-xs text-gray-400 mt-0.5">Primary sales, quota and check-ins per event.</p>
                </div>
                <div className="flex items-center gap-1 bg-gray-900/80 p-1 rounded-xl border border-gray-800 text-xs font-medium">
                  {(['ALL', 'LIVE', 'DRAFT', 'COMPLETED'] as const).map((tab) => (
                    <button
                      key={tab}
                      onClick={() => setSelectedFilter(tab)}
                      className={`px-3 py-1.5 rounded-lg transition ${
                        selectedFilter === tab ? 'bg-emerald-500 text-gray-950 font-bold shadow' : 'text-gray-400 hover:text-white'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search your events…"
                  className="w-full pl-10 pr-4 py-2 rounded-xl bg-gray-900/80 border border-gray-800 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500/50"
                />
              </div>

              {filteredEvents.length === 0 ? (
                <EmptyState
                  title={data.events.length ? 'No matching events' : 'No events yet'}
                  message={data.events.length ? 'Try another filter.' : 'Create your first event to start selling NFT tickets.'}
                />
              ) : (
                <div className="space-y-4">
                  {filteredEvents.map((evt) => {
                    const badge = STATUS_BADGE[evt.status];
                    const salesPercent = evt.totalCapacity ? Math.round((evt.ticketsSold / evt.totalCapacity) * 100) : 0;
                    return (
                      <motion.div
                        key={evt.id}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="bg-gray-900/60 hover:bg-gray-900 border border-gray-800/80 hover:border-emerald-500/40 rounded-2xl p-4 transition-all duration-300 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 group"
                      >
                        <div className="flex items-center gap-4 min-w-0 w-full sm:w-auto">
                          <div className="relative w-16 h-16 rounded-xl overflow-hidden shrink-0 border border-gray-800 bg-gray-950">
                            <Poster src={ipfsToHttp(evt.posterCID)} alt={evt.name} className="w-full h-full object-cover" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              {badge && (
                                <Badge variant={badge.variant} showDot={evt.status === 'active'} className="text-[10px]">
                                  {badge.label}
                                </Badge>
                              )}
                              <span className="text-[11px] text-gray-400 font-mono">
                                {pct(evt.attendanceRate)} checked in
                              </span>
                            </div>
                            <h3 className="text-sm font-bold text-white truncate group-hover:text-emerald-400 transition-colors">
                              {evt.name}
                            </h3>
                            <p className="text-xs text-gray-400 flex items-center gap-1 mt-0.5">
                              <Calendar className="w-3 h-3 text-gray-500" /> {formatDate(evt.eventDate)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-6 w-full sm:w-auto border-t sm:border-t-0 border-gray-800/80 pt-3 sm:pt-0">
                          <div className="text-right min-w-[120px]">
                            <div className="text-xs font-mono text-white font-bold">
                              {evt.ticketsSold} / {evt.totalCapacity}{' '}
                              <span className="text-gray-500 text-[10px]">({salesPercent}%)</span>
                            </div>
                            <div className="w-24 bg-gray-800 h-1.5 rounded-full overflow-hidden mt-1 ml-auto">
                              <div className="bg-emerald-400 h-full rounded-full" style={{ width: `${Math.min(100, salesPercent)}%` }} />
                            </div>
                            <p className="text-[11px] font-mono text-emerald-400 font-bold mt-1">{formatEth(evt.revenue)} ETH</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Link href={`/events/${evt.id}`}>
                              <Button variant="ghost" size="sm" icon={<Eye className="w-3.5 h-3.5 text-gray-400" />}>
                                View
                              </Button>
                            </Link>
                            <Link href={`/organizer/scanner?event=${evt.id}`}>
                              <Button variant="outline" size="sm" icon={<QrCode className="w-3.5 h-3.5 text-emerald-400" />}>
                                Scan
                              </Button>
                            </Link>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Recent check-ins */}
          <div className="space-y-6">
            <div className="bg-[#0B0F17]/90 border border-gray-800 rounded-3xl p-6 shadow-xl space-y-5">
              <div className="flex items-center justify-between border-b border-gray-800/80 pb-4">
                <div>
                  <h2 className="text-base font-bold text-white flex items-center gap-2">
                    <QrCode className="w-4 h-4 text-emerald-400" /> Recent Gate Scans
                  </h2>
                  <p className="text-[11px] text-gray-400 mt-0.5">Latest verified entries across your events</p>
                </div>
                <button
                  onClick={reload}
                  className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800"
                  title="Refresh"
                >
                  <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {data.recentCheckIns.length === 0 ? (
                <p className="text-xs text-gray-400">No check-ins yet.</p>
              ) : (
                <div className="space-y-3">
                  {data.recentCheckIns.map((chk) => (
                    <div
                      key={chk.tokenId}
                      className="bg-gray-900/60 border border-gray-800/80 rounded-2xl p-3.5 hover:border-gray-700 transition"
                    >
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono font-bold text-emerald-400">#{chk.tokenId}</span>
                          <Badge variant="success" showDot className="text-[10px] py-0 px-2">
                            VERIFIED
                          </Badge>
                        </div>
                        <span className="text-[11px] text-gray-500 font-mono">{formatDateTime(chk.usedAt)}</span>
                      </div>
                      <p className="text-xs font-bold text-white truncate">{chk.eventName}</p>
                      <div className="text-[11px] text-gray-500 font-mono mt-1.5 pt-1.5 border-t border-gray-800/60">
                        {shortAddress(chk.wallet)}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-2 text-center">
                <Link href="/organizer/scanner" className="text-xs text-emerald-400 hover:underline inline-flex items-center gap-1 font-semibold">
                  Launch QR Scanner <ChevronRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="min-h-screen pb-20 pt-8 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto space-y-10">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6 pb-6 border-b border-gray-800/80">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono text-emerald-400 mb-1.5">
            <Sparkles className="w-3.5 h-3.5" /> ORGANIZER STUDIO
          </div>
          <h1 className="text-3xl sm:text-4xl font-black text-white tracking-tight">Event Management & Analytics</h1>
          <p className="text-gray-400 text-sm mt-1 max-w-2xl">
            Track primary sales, gate attendance and quota for every event you run.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <Link href="/organizer/scanner">
            <Button variant="outline" size="md" icon={<QrCode className="w-4 h-4 text-emerald-400" />}>
              Open Ticket Scanner
            </Button>
          </Link>
          <Link href="/organizer/events/new">
            <Button variant="primary" size="md" icon={<Plus className="w-4 h-4" />}>
              Create New Event
            </Button>
          </Link>
        </div>
      </div>
      {body}
    </div>
  );
}

const ACCENTS = {
  emerald: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400',
  teal: 'bg-teal-500/10 border-teal-500/30 text-teal-400',
  cyan: 'bg-cyan-500/10 border-cyan-500/30 text-cyan-400',
  violet: 'bg-violet-500/10 border-violet-500/30 text-violet-400',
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
    <Card className="bg-[#0B0F17]/90 border border-gray-800">
      <CardContent className="p-5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">{label}</span>
          <div className={`w-8 h-8 rounded-lg border flex items-center justify-center ${ACCENTS[accent]}`}>{icon}</div>
        </div>
        <div className="mt-3">
          <h2 className="text-2xl font-black text-white font-mono">{value}</h2>
          <p className="text-xs text-gray-400 font-mono mt-0.5">{sub}</p>
        </div>
      </CardContent>
    </Card>
  );
}
