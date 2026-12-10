'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  ImagePlus,
  Loader2,
  Rocket,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '@/components/auth/AuthProvider';
import { LoadingState, RoleRequired, SignInRequired } from '@/components/ui/PageState';
import { createEvent } from '@/lib/api/endpoints';
import type { ApiEvent } from '@/lib/api/types';
import { errorMessage, explorerTxUrl, formatEth, isRealTxHash } from '@/lib/format';
import {
  POSTER_TYPES,
  toEventFormData,
  validateEventForm,
  type EventFormErrors,
  type EventFormValues,
} from '@/lib/eventForm';

const EMPTY: EventFormValues = {
  name: '',
  description: '',
  location: '',
  eventDate: '',
  saleDeadline: '',
  ticketPrice: '0.01',
  maxResalePrice: '0.015',
  totalCapacity: '100',
};

const input =
  'w-full min-h-[44px] px-3.5 py-2.5 rounded-[2px] bg-[#07060c] border border-white/20 text-sm text-[#f7f6fa] placeholder-[#9d9bb5] focus:outline-none focus:border-[#d8f658]';

export default function NewEventPage() {
  const { session, status } = useAuth();
  const allowed = session?.role === 'organizer' || session?.role === 'admin';

  return (
    <div className="min-h-screen pb-20 pt-8 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto">
      <div className="mb-8 space-y-2">
        <Link
          href="/organizer/dashboard"
          className="font-mono text-xs uppercase tracking-[0.06em] text-[#d8f658] hover:underline inline-flex items-center gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /> Back to Organizer Studio
        </Link>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold uppercase text-[#f7f6fa] tracking-tight">
          Create Event
        </h1>
        <p className="text-sm text-[#d4d2e3] max-w-2xl">
          The poster and ERC-721 metadata upload to IPFS, then the event registers on the ticket contract with its resale cap and sale deadline.
        </p>
      </div>

      {!session ? (
        status === 'signing-in' ? (
          <LoadingState label="Signing in..." />
        ) : (
          <SignInRequired message="Sign in with an organizer account to create events." />
        )
      ) : !allowed ? (
        <RoleRequired roles="organizer or admin" />
      ) : (
        <EventForm token={session.token} />
      )}
    </div>
  );
}

function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#d4d2e3] block">{label}</span>
      {children}
      {error ? (
        <span className="font-mono text-[11px] text-[#f87171] block">{error}</span>
      ) : (
        hint && <span className="font-mono text-[11px] text-[#9d9bb5] block">{hint}</span>
      )}
    </label>
  );
}

function EventForm({ token }: { token: string }) {
  const [values, setValues] = useState<EventFormValues>(EMPTY);
  const [poster, setPoster] = useState<File | null>(null);
  const [errors, setErrors] = useState<EventFormErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [created, setCreated] = useState<ApiEvent | null>(null);

  const posterPreview = useMemo(() => (poster ? URL.createObjectURL(poster) : ''), [poster]);
  useEffect(() => {
    if (!posterPreview) return;
    return () => URL.revokeObjectURL(posterPreview);
  }, [posterPreview]);

  const set = (field: keyof EventFormValues) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setValues((prev) => ({ ...prev, [field]: e.target.value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const found = validateEventForm(values, poster);
    setErrors(found);
    if (Object.keys(found).length > 0 || !poster) return;

    setSubmitting(true);
    setSubmitError(null);
    try {
      setCreated(await createEvent(token, toEventFormData(values, poster, poster.name)));
    } catch (err) {
      setSubmitError(errorMessage(err, 'Event creation failed'));
    } finally {
      setSubmitting(false);
    }
  };

  if (created) {
    return (
      <div className="board-panel-strong p-8 text-center space-y-5">
        <CheckCircle2 className="w-14 h-14 text-[#4ade80] mx-auto" aria-hidden="true" />
        <div>
          <h2 className="font-display text-2xl font-extrabold uppercase text-[#f7f6fa]">Event Created</h2>
          <p className="text-sm text-[#d4d2e3] mt-1">
            {created.name} is registered on-chain as event #{created.onChainEventId} and is now on sale.
          </p>
        </div>
        {created.onChainTxHash && isRealTxHash(created.onChainTxHash) && (
          <a
            href={explorerTxUrl(created.onChainTxHash)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-[#43cae8] hover:underline font-mono"
          >
            Registration transaction <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        )}
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href={`/events/${created._id}`}
            className="min-h-[44px] px-5 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c] inline-flex items-center justify-center"
          >
            View Event Page
          </Link>
          <Link
            href="/organizer/dashboard"
            className="min-h-[44px] px-5 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#07060c] border border-white/25 text-[#f7f6fa] inline-flex items-center justify-center"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <section className="board-panel p-6 space-y-4">
        <h2 className="font-mono text-xs font-semibold text-[#d8f658] uppercase tracking-[0.08em]">1. Event Details</h2>
        <Field label="Event name" error={errors.name}>
          <input className={input} value={values.name} onChange={set('name')} maxLength={120} />
        </Field>
        <Field label="Description" error={errors.description}>
          <textarea className={input} rows={4} value={values.description} onChange={set('description')} maxLength={2000} />
        </Field>
        <Field label="Venue & city" error={errors.location}>
          <input className={input} value={values.location} onChange={set('location')} maxLength={200} />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Event date & time" error={errors.eventDate}>
            <input type="datetime-local" className={input} value={values.eventDate} onChange={set('eventDate')} />
          </Field>
          <Field
            label="Sale deadline"
            error={errors.saleDeadline}
            hint="Primary sales and resales stop at this time."
          >
            <input type="datetime-local" className={input} value={values.saleDeadline} onChange={set('saleDeadline')} />
          </Field>
        </div>
      </section>

      <section className="board-panel p-6 space-y-4">
        <h2 className="font-mono text-xs font-semibold text-[#43cae8] uppercase tracking-[0.08em]">2. Poster</h2>
        <div className="flex flex-col sm:flex-row gap-4 items-start">
          <div className="w-full sm:w-56 aspect-[16/10] rounded-[2px] bg-[#07060c] border border-dashed border-white/25 overflow-hidden flex items-center justify-center shrink-0">
            {posterPreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={posterPreview} alt="Poster preview" className="w-full h-full object-cover" />
            ) : (
              <ImagePlus className="w-8 h-8 text-[#9d9bb5]" aria-hidden="true" />
            )}
          </div>
          <Field label="Poster image" error={errors.poster} hint="JPEG, PNG or WebP, up to 5 MB. Uploaded to IPFS.">
            <input
              type="file"
              accept={POSTER_TYPES.join(',')}
              onChange={(e) => setPoster(e.target.files?.[0] ?? null)}
              className="block font-mono text-xs text-[#d4d2e3] file:mr-3 file:px-3.5 file:py-2 file:rounded-[2px] file:border file:border-white/25 file:bg-[#07060c] file:text-[#f7f6fa] file:font-mono file:text-xs file:uppercase"
            />
          </Field>
        </div>
      </section>

      <section className="board-panel p-6 space-y-4">
        <h2 className="font-mono text-xs font-semibold text-[#fbbf24] uppercase tracking-[0.08em]">3. Pricing &amp; Supply</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Field label="Ticket price (ETH)" error={errors.ticketPrice} hint="0 for a free event.">
            <input type="number" step="any" min="0" className={`${input} font-mono`} value={values.ticketPrice} onChange={set('ticketPrice')} />
          </Field>
          <Field label="Max resale price (ETH)" error={errors.maxResalePrice} hint="Enforced by contract.">
            <input
              type="number"
              step="any"
              min="0"
              className={`${input} font-mono`}
              value={values.maxResalePrice}
              onChange={set('maxResalePrice')}
            />
          </Field>
          <Field label="Total capacity" error={errors.totalCapacity}>
            <input type="number" step="1" min="1" className={`${input} font-mono`} value={values.totalCapacity} onChange={set('totalCapacity')} />
          </Field>
        </div>
        <div className="flex items-start gap-2.5 p-3.5 rounded-[2px] bg-[#07060c] border border-[#43cae8]/35 text-xs text-[#d4d2e3]">
          <ShieldCheck className="w-4 h-4 text-[#43cae8] shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Buyers pay {Number(values.ticketPrice) > 0 ? `${formatEth(Number(values.ticketPrice))} ETH` : 'nothing'} directly to your signed-in wallet. Each wallet can hold at most 4 tickets for this event.
          </span>
        </div>
      </section>

      {submitError && (
        <div role="alert" className="flex items-start gap-2.5 p-4 rounded-[2px] bg-[#f87171]/10 border border-[#f87171]/50 text-sm text-[#f87171]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{submitError}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="w-full min-h-[48px] rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c] disabled:opacity-50 flex items-center justify-center gap-2 transition-colors"
      >
        {submitting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Rocket className="w-4 h-4" aria-hidden="true" />}
        {submitting ? 'Uploading to IPFS and registering on-chain...' : 'Deploy Event On-Chain'}
      </button>
    </form>
  );
}
