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
  Sparkles,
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
  'w-full px-4 py-2.5 rounded-xl bg-gray-900/80 border border-gray-800 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500/60';

export default function NewEventPage() {
  const { session, status } = useAuth();
  const allowed = session?.role === 'organizer' || session?.role === 'admin';

  return (
    <div className="min-h-screen pb-20 pt-8 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto">
      <div className="mb-8">
        <Link
          href="/organizer/dashboard"
          className="text-xs font-mono text-emerald-400 hover:underline inline-flex items-center gap-1 mb-2"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Organizer Studio
        </Link>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight flex items-center gap-3">
          <Sparkles className="w-8 h-8 text-emerald-400" /> Create Event
        </h1>
        <p className="text-sm text-gray-400 mt-2 max-w-2xl">
          The poster and ERC-721 metadata go to IPFS, then the event is registered on the ticket contract with its
          resale cap and sale deadline. Tickets go on sale as soon as registration confirms.
        </p>
      </div>

      {!session ? (
        status === 'signing-in' ? (
          <LoadingState label="Signing in…" />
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
      <span className="text-xs font-semibold text-gray-300">{label}</span>
      {children}
      {error ? (
        <span className="text-[11px] text-rose-400 block">{error}</span>
      ) : (
        hint && <span className="text-[11px] text-gray-500 block">{hint}</span>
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
      <div className="rounded-3xl bg-[#0B0F17] border border-emerald-500/30 p-8 text-center space-y-5">
        <CheckCircle2 className="w-16 h-16 text-emerald-400 mx-auto" />
        <div>
          <h3 className="text-2xl font-black text-white">Event Created</h3>
          <p className="text-sm text-gray-400 mt-1">
            {created.name} is registered on-chain as event #{created.onChainEventId} and is now on sale.
          </p>
        </div>
        {created.onChainTxHash && isRealTxHash(created.onChainTxHash) && (
          <a
            href={explorerTxUrl(created.onChainTxHash)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:underline font-mono"
          >
            Registration transaction <ExternalLink className="w-3 h-3" />
          </a>
        )}
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href={`/events/${created._id}`}
            className="px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-black"
          >
            View Event Page
          </Link>
          <Link
            href="/organizer/dashboard"
            className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-gray-900 border border-gray-800 text-gray-200"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <section className="rounded-3xl bg-[#0B0F17] border border-gray-800 p-6 space-y-4">
        <h2 className="text-sm font-bold text-emerald-400 uppercase tracking-wider">1. Event details</h2>
        <Field label="Event name" error={errors.name}>
          <input className={input} value={values.name} onChange={set('name')} maxLength={120} />
        </Field>
        <Field label="Description" error={errors.description}>
          <textarea className={input} rows={4} value={values.description} onChange={set('description')} maxLength={2000} />
        </Field>
        <Field label="Location" error={errors.location}>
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

      <section className="rounded-3xl bg-[#0B0F17] border border-gray-800 p-6 space-y-4">
        <h2 className="text-sm font-bold text-cyan-400 uppercase tracking-wider">2. Poster</h2>
        <div className="flex flex-col sm:flex-row gap-4 items-start">
          <div className="w-full sm:w-56 h-40 rounded-2xl bg-gray-900 border border-dashed border-gray-700 overflow-hidden flex items-center justify-center">
            {posterPreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={posterPreview} alt="Poster preview" className="w-full h-full object-cover" />
            ) : (
              <ImagePlus className="w-8 h-8 text-gray-600" />
            )}
          </div>
          <Field label="Poster image" error={errors.poster} hint="JPEG, PNG or WebP, up to 5 MB. Uploaded to IPFS.">
            <input
              type="file"
              accept={POSTER_TYPES.join(',')}
              onChange={(e) => setPoster(e.target.files?.[0] ?? null)}
              className="block text-xs text-gray-300 file:mr-3 file:px-3 file:py-2 file:rounded-lg file:border-0 file:bg-gray-800 file:text-gray-200"
            />
          </Field>
        </div>
      </section>

      <section className="rounded-3xl bg-[#0B0F17] border border-gray-800 p-6 space-y-4">
        <h2 className="text-sm font-bold text-amber-400 uppercase tracking-wider">3. Pricing & supply</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Field label="Ticket price (ETH)" error={errors.ticketPrice} hint="0 for a free event.">
            <input type="number" step="any" min="0" className={input} value={values.ticketPrice} onChange={set('ticketPrice')} />
          </Field>
          <Field label="Max resale price (ETH)" error={errors.maxResalePrice} hint="Enforced by the contract.">
            <input
              type="number"
              step="any"
              min="0"
              className={input}
              value={values.maxResalePrice}
              onChange={set('maxResalePrice')}
            />
          </Field>
          <Field label="Total capacity" error={errors.totalCapacity}>
            <input type="number" step="1" min="1" className={input} value={values.totalCapacity} onChange={set('totalCapacity')} />
          </Field>
        </div>
        <div className="flex items-start gap-2 p-3 rounded-xl bg-cyan-500/5 border border-cyan-500/20 text-xs text-cyan-200">
          <ShieldCheck className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>
            Buyers pay {Number(values.ticketPrice) > 0 ? `${formatEth(Number(values.ticketPrice))} ETH` : 'nothing'} to your
            signed-in wallet. Each wallet can hold at most 4 tickets for this event.
          </span>
        </div>
      </section>

      {submitError && (
        <div className="flex items-start gap-2 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-200">
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>{submitError}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="w-full py-4 rounded-2xl font-black text-sm bg-gradient-to-r from-emerald-400 via-cyan-400 to-emerald-400 text-black hover:brightness-110 disabled:opacity-60 flex items-center justify-center gap-2"
      >
        {submitting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Rocket className="w-5 h-5" />}
        {submitting ? 'Uploading to IPFS and registering on-chain…' : 'Create Event'}
      </button>
    </form>
  );
}
