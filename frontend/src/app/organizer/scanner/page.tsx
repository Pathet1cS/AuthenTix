'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import jsQR from 'jsqr';
import { motion, AnimatePresence } from 'framer-motion';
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
import { verifyTicket } from '@/lib/api/endpoints';
import { ApiError } from '@/lib/api/client';
import { parseQrPayload } from '@/lib/qr';
import { classifyVerifyError, type ScanOutcome } from '@/lib/scan';
import { shortAddress } from '@/lib/format';

interface ScanLog {
  id: number;
  tokenId: string;
  wallet: string;
  time: string;
  outcome: ScanOutcome;
  message: string;
}

const OUTCOME_UI: Record<ScanOutcome, { title: string; badge: 'success' | 'danger' | 'warning'; ring: string }> = {
  granted: { title: 'ENTRY GRANTED', badge: 'success', ring: 'border-emerald-500 bg-emerald-500/10 text-emerald-300' },
  used: { title: 'ALREADY USED', badge: 'warning', ring: 'border-amber-500 bg-amber-500/10 text-amber-300' },
  expired: { title: 'QR EXPIRED', badge: 'warning', ring: 'border-amber-500 bg-amber-500/10 text-amber-300' },
  invalid: { title: 'INVALID TICKET', badge: 'danger', ring: 'border-rose-500 bg-rose-500/10 text-rose-300' },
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
          <LoadingState label="Signing in…" />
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
      <Scanner token={session.token} />
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#07090E] text-gray-100 pb-16 pt-4 px-3 sm:px-6 max-w-4xl mx-auto">
      <header className="mb-6 flex items-center gap-3 border-b border-gray-800/80 pb-4">
        <Link
          href="/organizer/dashboard"
          className="p-2.5 rounded-xl bg-gray-900/80 border border-gray-800 text-gray-400 hover:text-white hover:border-gray-700 transition-all"
          title="Back to Organizer Dashboard"
        >
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div>
          <h1 className="text-xl font-bold text-white tracking-tight">Gate Verification Scanner</h1>
          <p className="text-xs text-gray-400 font-mono">Scan the attendee&apos;s dynamic entry QR</p>
        </div>
      </header>
      {children}
    </div>
  );
}

function Scanner({ token }: { token: string }) {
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
          const res = await verifyTicket(token, payload);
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
    [token, muted]
  );

  // Decode camera frames while the camera is on and no result is showing.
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
          // The same code stays in view after a scan; ignore it until a new one appears.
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
      <div className="rounded-3xl bg-[#0B0F17] border border-gray-800 p-4 space-y-4">
        <div className="relative aspect-square sm:aspect-video w-full rounded-2xl overflow-hidden bg-black flex items-center justify-center">
          <video ref={videoRef} className={`w-full h-full object-cover ${cameraOn ? '' : 'hidden'}`} muted playsInline />
          <canvas ref={canvasRef} className="hidden" />
          {!cameraOn && (
            <div className="text-center space-y-3 p-6">
              <QrCode className="w-12 h-12 text-emerald-400 mx-auto" />
              <p className="text-sm text-gray-400">Start the camera and point it at the attendee&apos;s entry QR.</p>
              {cameraError && <p className="text-xs text-rose-400">{cameraError}</p>}
            </div>
          )}
          {cameraOn && <div className="absolute inset-10 border-2 border-emerald-400/70 rounded-2xl pointer-events-none" />}
          {verifying && (
            <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
              <Loader2 className="w-10 h-10 text-emerald-400 animate-spin" />
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={cameraOn ? stopCamera : startCamera}
            className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-black"
          >
            {cameraOn ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
            {cameraOn ? 'Stop Camera' : 'Start Camera'}
          </button>
          <button
            onClick={() => setMuted((m) => !m)}
            className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-gray-900 border border-gray-800 text-gray-300 inline-flex items-center gap-2"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            {muted ? 'Muted' : 'Sound on'}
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
        className="rounded-3xl bg-[#0B0F17] border border-gray-800 p-4 space-y-3"
      >
        <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-400 flex items-center gap-1.5">
          <ClipboardPaste className="w-3.5 h-3.5" /> Paste QR payload
        </h3>
        <textarea
          value={manualInput}
          onChange={(e) => setManualInput(e.target.value)}
          rows={3}
          placeholder='{"tokenId":"1","walletAddress":"0x…","nonce":"…","expiresAt":…,"signature":"0x…"}'
          className="w-full px-3 py-2 rounded-xl bg-gray-900 border border-gray-800 text-xs font-mono text-white placeholder-gray-600 focus:outline-none focus:border-emerald-500/50"
        />
        <button
          type="submit"
          disabled={verifying || !manualInput.trim()}
          className="px-4 py-2 rounded-xl text-xs font-bold bg-gray-800 hover:bg-gray-700 text-white disabled:opacity-40"
        >
          Verify
        </button>
      </form>

      {/* Session stats + log */}
      <div className="rounded-3xl bg-[#0B0F17] border border-gray-800 p-4 space-y-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-300 flex items-center gap-1.5">
          <Activity className="w-3.5 h-3.5 text-emerald-400" /> This session
        </h3>
        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="p-3 rounded-2xl bg-gray-900/60 border border-gray-800">
            <p className="text-2xl font-bold font-mono">{stats.total}</p>
            <p className="text-[11px] text-gray-400">Scanned</p>
          </div>
          <div className="p-3 rounded-2xl bg-gray-900/60 border border-gray-800">
            <p className="text-2xl font-bold font-mono text-emerald-400">{stats.granted}</p>
            <p className="text-[11px] text-gray-400">Granted</p>
          </div>
          <div className="p-3 rounded-2xl bg-gray-900/60 border border-gray-800">
            <p className="text-2xl font-bold font-mono text-rose-400">{stats.rejected}</p>
            <p className="text-[11px] text-gray-400">Rejected</p>
          </div>
        </div>
        <div className="space-y-2">
          {logs.length === 0 && <p className="text-xs text-gray-500">No scans yet.</p>}
          {logs.map((log) => (
            <div key={log.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-900/60 border border-gray-800 text-xs">
              <div className="min-w-0">
                <span className="font-mono font-bold text-white">#{log.tokenId}</span>
                <span className="text-gray-500 font-mono ml-2">{shortAddress(log.wallet)}</span>
                <p className="text-[11px] text-gray-400 truncate">{log.message}</p>
              </div>
              <div className="text-right shrink-0">
                <Badge variant={OUTCOME_UI[log.outcome].badge} className="text-[10px]">
                  {OUTCOME_UI[log.outcome].title}
                </Badge>
                <p className="text-[10px] text-gray-500 font-mono mt-1">{log.time}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Result overlay */}
      <AnimatePresence>
        {result && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/80 backdrop-blur-md"
              onClick={() => setResult(null)}
            />
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className={`relative z-10 w-full max-w-sm rounded-3xl border-2 p-6 text-center space-y-4 bg-[#0B0F17] ${OUTCOME_UI[result.outcome].ring}`}
            >
              {result.outcome === 'granted' ? (
                <CheckCircle2 className="w-16 h-16 mx-auto" />
              ) : result.outcome === 'invalid' ? (
                <XCircle className="w-16 h-16 mx-auto" />
              ) : (
                <AlertTriangle className="w-16 h-16 mx-auto" />
              )}
              <h2 className="text-2xl font-black tracking-wider">{OUTCOME_UI[result.outcome].title}</h2>
              <p className="text-sm text-gray-300">
                Ticket <span className="font-mono font-bold">#{result.tokenId}</span>
                {result.wallet && <> • {shortAddress(result.wallet)}</>}
              </p>
              <p className="text-xs text-gray-400">{result.message}</p>
              <button
                onClick={() => setResult(null)}
                className="w-full py-3 rounded-xl text-sm font-bold bg-white text-black hover:bg-gray-200"
              >
                Scan Next
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
