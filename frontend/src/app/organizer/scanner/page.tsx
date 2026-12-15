'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import jsQR from 'jsqr';
import {
  ArrowLeft,
  Camera,
  CameraOff,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Activity,
  QrCode,
  ClipboardPaste,
  Volume2,
  VolumeX,
  Loader2,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { useAuth } from '@/components/auth/AuthProvider';
import { LoadingState, RoleRequired, SignInRequired } from '@/components/ui/PageState';
import { getOrganizerAnalytics, verifyTicket } from '@/lib/api/endpoints';
import { ApiError } from '@/lib/api/client';
import { parseQrPayload } from '@/lib/qr';
import { classifyVerifyError, type ScanOutcome } from '@/lib/scan';
import { shortAddress } from '@/lib/format';
import { useApiData } from '@/lib/useApiData';

interface ScanLog {
  id: number;
  tokenId: string;
  wallet: string;
  time: string;
  outcome: ScanOutcome;
  message: string;
}

const OUTCOME_UI: Record<ScanOutcome, { title: string; badge: 'success' | 'danger' | 'warning'; ring: string }> = {
  granted: { title: 'ENTRY GRANTED', badge: 'success', ring: 'border-[#4ade80] text-[#4ade80]' },
  used: { title: 'ALREADY USED', badge: 'warning', ring: 'border-[#fbbf24] text-[#fbbf24]' },
  expired: { title: 'QR EXPIRED', badge: 'warning', ring: 'border-[#fbbf24] text-[#fbbf24]' },
  invalid: { title: 'INVALID TICKET', badge: 'danger', ring: 'border-[#f87171] text-[#f87171]' },
};

function beep(ok: boolean) {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    osc.frequency.value = ok ? 880 : 220;
    osc.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.15 : 0.4));
    osc.onended = () => void ctx.close();
  } catch {
    // audio unavailable
  }
}

export default function TicketScannerPage() {
  const { session, status } = useAuth();
  const allowed = session?.role === 'organizer' || session?.role === 'admin';

  if (!session) {
    return (
      <Shell>
        {status === 'signing-in' ? (
          <LoadingState label="Signing in..." />
        ) : (
          <SignInRequired message="Sign in with an organizer account to scan tickets." />
        )}
      </Shell>
    );
  }
  if (!allowed) {
    return (
      <Shell>
        <RoleRequired roles="organizer or admin" />
      </Shell>
    );
  }
  return (
    <Shell>
      <Suspense fallback={<LoadingState label="Loading..." />}>
        <EventBoundScanner token={session.token} />
      </Suspense>
    </Shell>
  );
}

// The scanner is bound to one event: tickets of any other event are rejected
// by the backend. The event comes from ?event=<id> (dashboard "Scan" button)
// or from the picker below.
function EventBoundScanner({ token }: { token: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const eventId = useSearchParams().get('event');
  const { data, error, loading } = useApiData((signal) => getOrganizerAnalytics(token, signal), [token], true);

  const select = (id: string | null) => {
    router.replace(id ? `${pathname}?event=${encodeURIComponent(id)}` : pathname);
  };

  if (loading) return <LoadingState label="Loading your events..." />;
  const events = data?.events ?? [];
  const selected = eventId ? events.find((e) => e.id === eventId) : undefined;

  if (!selected) {
    return (
      <div className="board-panel p-5 space-y-3">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#d4d2e3]">
          Choose the event to scan for
        </h2>
        {eventId && <p className="font-mono text-xs text-[#f87171]">That event is not available to this account.</p>}
        {error && <p className="font-mono text-xs text-[#f87171]">{error}</p>}
        {events.length === 0 && !error && <p className="font-mono text-xs text-[#9d9bb5]">No events found.</p>}
        {events.map((evt) => (
          <button
            key={evt.id}
            type="button"
            onClick={() => select(evt.id)}
            className="w-full min-h-[44px] px-3 text-left rounded-[2px] bg-[#07060c] border border-white/20 hover:border-[#d8f658] text-sm text-[#f7f6fa]"
          >
            {evt.name}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="board-panel p-4 flex items-center justify-between gap-3">
        <p className="text-sm text-[#f7f6fa]">
          Scanning for <span className="font-semibold text-[#d8f658]">{selected.name}</span>
        </p>
        <button
          type="button"
          onClick={() => select(null)}
          className="font-mono text-xs uppercase tracking-[0.06em] text-[#d4d2e3] hover:text-[#d8f658]"
        >
          Change event
        </button>
      </div>
      <Scanner key={selected.id} token={token} eventId={selected.id} />
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen text-[#f7f6fa] pb-16 pt-6 px-4 sm:px-6 max-w-4xl mx-auto">
      <div className="mb-6 flex items-center gap-3.5 border-b border-white/14 pb-4">
        <Link
          href="/organizer/dashboard"
          className="w-11 h-11 rounded-[2px] bg-[#100e1b] border border-white/20 text-[#d4d2e3] hover:text-[#d8f658] hover:border-[#d8f658] inline-flex items-center justify-center transition-colors shrink-0"
          aria-label="Back to Organizer Studio"
        >
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
        </Link>
        <div>
          <h1 className="font-display text-2xl font-extrabold uppercase text-[#f7f6fa] tracking-tight">
            Gate Verification Scanner
          </h1>
          <p className="text-xs text-[#9d9bb5] font-mono">Scan the attendee&apos;s 30-second rotating entry QR</p>
        </div>
      </div>
      {children}
    </div>
  );
}

function Scanner({ token, eventId }: { token: string; eventId: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const busyRef = useRef(false);
  const lastTextRef = useRef<string>('');

  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState<ScanLog | null>(null);
  const [logs, setLogs] = useState<ScanLog[]>([]);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOn(false);
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  useEffect(() => {
    if (!result) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setResult(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [result]);

  const handleScan = useCallback(
    async (text: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setVerifying(true);
      const payload = parseQrPayload(text);
      const time = new Date().toLocaleTimeString();
      let log: ScanLog;
      if (!payload) {
        log = { id: Date.now(), tokenId: '?', wallet: '', time, outcome: 'invalid', message: 'Not an AuthenTix entry QR' };
      } else {
        try {
          const res = await verifyTicket(token, payload, eventId);
          log = {
            id: Date.now(),
            tokenId: res.tokenId,
            wallet: payload.walletAddress,
            time,
            outcome: 'granted',
            message: 'Signature, owner and nonce verified. Ticket marked used on-chain.',
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Verification failed';
          log = {
            id: Date.now(),
            tokenId: payload.tokenId,
            wallet: payload.walletAddress,
            time,
            outcome: classifyVerifyError(err instanceof ApiError ? err.status : 0, message),
            message,
          };
        }
      }
      if (!muted) beep(log.outcome === 'granted');
      setResult(log);
      setLogs((prev) => [log, ...prev].slice(0, 50));
      setVerifying(false);
      busyRef.current = false;
    },
    [token, eventId, muted]
  );

  useEffect(() => {
    if (!cameraOn) return;
    let raf = 0;
    const tick = () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA && !busyRef.current && !result) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
          if (code?.data && code.data !== lastTextRef.current) {
            lastTextRef.current = code.data;
            void handleScan(code.data);
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cameraOn, result, handleScan]);

  const startCamera = async () => {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraOn(true);
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Camera unavailable');
    }
  };

  const stats = {
    total: logs.length,
    granted: logs.filter((l) => l.outcome === 'granted').length,
    rejected: logs.filter((l) => l.outcome !== 'granted').length,
  };

  return (
    <div className="space-y-6">
      {/* Viewfinder */}
      <div className="board-panel p-4 space-y-4">
        <div className="relative aspect-square sm:aspect-video w-full rounded-[2px] overflow-hidden bg-[#07060c] border border-white/14 flex items-center justify-center">
          <video ref={videoRef} className={`w-full h-full object-cover ${cameraOn ? '' : 'hidden'}`} muted playsInline />
          <canvas ref={canvasRef} className="hidden" />
          {!cameraOn && (
            <div className="text-center space-y-3 p-6">
              <QrCode className="w-12 h-12 text-[#d8f658] mx-auto" aria-hidden="true" />
              <p className="text-sm text-[#d4d2e3]">Start the camera and point it at the attendee&apos;s entry QR.</p>
              {cameraError && <p className="font-mono text-xs text-[#f87171]">{cameraError}</p>}
            </div>
          )}
          {cameraOn && <div className="absolute inset-10 border-2 border-[#d8f658] pointer-events-none" />}
          {verifying && (
            <div className="absolute inset-0 bg-[#07060c]/70 flex items-center justify-center">
              <Loader2 className="w-10 h-10 text-[#d8f658] animate-spin" aria-hidden="true" />
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={cameraOn ? stopCamera : startCamera}
            className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c] transition-colors"
          >
            {cameraOn ? <CameraOff className="w-4 h-4" aria-hidden="true" /> : <Camera className="w-4 h-4" aria-hidden="true" />}
            {cameraOn ? 'Stop Camera' : 'Start Camera'}
          </button>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="min-h-[44px] px-4 rounded-[2px] font-mono text-xs uppercase tracking-[0.06em] bg-[#07060c] border border-white/25 text-[#d4d2e3] hover:text-[#f7f6fa] inline-flex items-center gap-2"
          >
            {muted ? <VolumeX className="w-4 h-4" aria-hidden="true" /> : <Volume2 className="w-4 h-4" aria-hidden="true" />}
            {muted ? 'Muted' : 'Sound On'}
          </button>
        </div>
      </div>

      {/* Manual entry */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (manualInput.trim()) void handleScan(manualInput.trim());
          setManualInput('');
        }}
        className="board-panel p-5 space-y-3"
      >
        <label htmlFor="manual-qr-input" className="font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#d4d2e3] flex items-center gap-1.5">
          <ClipboardPaste className="w-3.5 h-3.5 text-[#43cae8]" aria-hidden="true" /> Paste QR Payload
        </label>
        <textarea
          id="manual-qr-input"
          value={manualInput}
          onChange={(e) => setManualInput(e.target.value)}
          rows={3}
          placeholder='{"tokenId":"1","walletAddress":"0x...","nonce":"...","expiresAt":0,"signature":"0x..."}'
          className="w-full px-3 py-2 rounded-[2px] bg-[#07060c] border border-white/20 text-xs font-mono text-[#f7f6fa] placeholder-[#9d9bb5] focus:outline-none focus:border-[#d8f658]"
        />
        <button
          type="submit"
          disabled={verifying || !manualInput.trim()}
          className="min-h-[40px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c] disabled:opacity-40 transition-colors"
        >
          Verify Payload
        </button>
      </form>

      {/* Session stats + log */}
      <div className="board-panel p-5 space-y-4">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#d4d2e3] flex items-center gap-1.5">
          <Activity className="w-3.5 h-3.5 text-[#d8f658]" aria-hidden="true" /> This Session
        </h2>
        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="p-3 rounded-[2px] bg-[#07060c] border border-white/14">
            <p className="text-2xl font-semibold font-mono tabular-nums text-[#f7f6fa]">{stats.total}</p>
            <p className="font-mono text-[10px] uppercase text-[#9d9bb5]">Scanned</p>
          </div>
          <div className="p-3 rounded-[2px] bg-[#07060c] border border-white/14">
            <p className="text-2xl font-semibold font-mono tabular-nums text-[#4ade80]">{stats.granted}</p>
            <p className="font-mono text-[10px] uppercase text-[#9d9bb5]">Granted</p>
          </div>
          <div className="p-3 rounded-[2px] bg-[#07060c] border border-white/14">
            <p className="text-2xl font-semibold font-mono tabular-nums text-[#f87171]">{stats.rejected}</p>
            <p className="font-mono text-[10px] uppercase text-[#9d9bb5]">Rejected</p>
          </div>
        </div>
        <div className="space-y-2">
          {logs.length === 0 && <p className="font-mono text-xs text-[#9d9bb5]">No scans recorded in this session.</p>}
          {logs.map((log) => (
            <div key={log.id} className="flex items-center justify-between gap-3 p-3 rounded-[2px] bg-[#07060c] border border-white/14 text-xs">
              <div className="min-w-0">
                <span className="font-mono font-semibold text-[#d8f658]">#{log.tokenId}</span>
                <span className="text-[#9d9bb5] font-mono ml-2">{shortAddress(log.wallet)}</span>
                <p className="text-[11px] text-[#d4d2e3] truncate mt-0.5">{log.message}</p>
              </div>
              <div className="text-right shrink-0">
                <Badge variant={OUTCOME_UI[log.outcome].badge} className="text-[10px]">
                  {OUTCOME_UI[log.outcome].title}
                </Badge>
                <p className="text-[10px] text-[#9d9bb5] font-mono mt-1">{log.time}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Result overlay */}
      {result && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#07060c]/80 backdrop-blur-sm"
            onClick={() => setResult(null)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            className={`relative z-10 w-full max-w-sm rounded-[4px] border-2 p-6 text-center space-y-4 bg-[#100e1b] shadow-2xl ${OUTCOME_UI[result.outcome].ring}`}
          >
            {result.outcome === 'granted' ? (
              <CheckCircle2 className="w-14 h-14 mx-auto" aria-hidden="true" />
            ) : result.outcome === 'invalid' ? (
              <XCircle className="w-14 h-14 mx-auto" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-14 h-14 mx-auto" aria-hidden="true" />
            )}
            <h2 className="font-display text-2xl font-extrabold uppercase tracking-wider">{OUTCOME_UI[result.outcome].title}</h2>
            <p className="text-sm text-[#f7f6fa]">
              Ticket <span className="font-mono font-semibold">#{result.tokenId}</span>
              {result.wallet && <> · {shortAddress(result.wallet)}</>}
            </p>
            <p className="text-xs text-[#d4d2e3]">{result.message}</p>
            <button
              type="button"
              onClick={() => setResult(null)}
              className="w-full min-h-[44px] rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c]"
            >
              Scan Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
