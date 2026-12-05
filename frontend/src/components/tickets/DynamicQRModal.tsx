"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { QRCodeSVG } from "qrcode.react";
import { useActiveAccount } from "thirdweb/react";
import { X, RefreshCw, ShieldCheck, Clock, AlertCircle, Loader2 } from "lucide-react";
import type { TicketView } from "@/lib/views";
import { buildSignedQrPayload, QR_VALIDITY_SECONDS, type QrPayload } from "@/lib/qr";
import { errorMessage } from "@/lib/format";

interface DynamicQRModalProps {
  isOpen: boolean;
  onClose: () => void;
  ticket?: TicketView | null;
}

/**
 * FR-07 dynamic entry QR: a payload signed by the holder's wallet, valid for 30s,
 * re-signed with a fresh nonce before it expires.
 */
export function DynamicQRModal({ isOpen, onClose, ticket }: DynamicQRModalProps) {
  const account = useActiveAccount();
  const [payload, setPayload] = useState<QrPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const inFlight = useRef(false);
  const payloadRef = useRef<QrPayload | null>(null);

  const canShow = Boolean(ticket && ticket.status === "ACTIVE" && account);
  const tokenId = ticket?.tokenId;

  const regenerate = useCallback(async () => {
    if (!tokenId || !account || inFlight.current) return;
    inFlight.current = true;
    setSigning(true);
    try {
      const next = await buildSignedQrPayload({ tokenId, account });
      payloadRef.current = next;
      setPayload(next);
      setNow(Date.now());
      setError(null);
    } catch (err) {
      setError(errorMessage(err, "Could not sign the entry QR"));
    } finally {
      inFlight.current = false;
      setSigning(false);
    }
  }, [tokenId, account]);

  // Sign on open, tick the countdown, and re-sign a couple of seconds before
  // expiry so the code on screen is never stale.
  useEffect(() => {
    if (!isOpen || !canShow) return;
    const first = setTimeout(() => void regenerate(), 0);
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      const p = payloadRef.current;
      if (!p || p.tokenId !== tokenId || p.expiresAt - Math.floor(t / 1000) <= 2) void regenerate();
    }, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [isOpen, canShow, tokenId, regenerate]);

  // Only show a code signed for this ticket (the modal is reused across tickets).
  const shown = payload && payload.tokenId === tokenId ? payload : null;
  const secondsLeft = shown ? Math.max(0, shown.expiresAt - Math.floor(now / 1000)) : 0;

  if (!isOpen) return null;

  const progressPercent = (secondsLeft / QR_VALIDITY_SECONDS) * 100;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-black/80 backdrop-blur-md"
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          transition={{ type: "spring", duration: 0.5, bounce: 0.2 }}
          className="relative z-10 w-full max-w-md bg-[#0B0F17]/95 border border-emerald-500/30 rounded-3xl p-6 shadow-2xl shadow-emerald-950/40 backdrop-blur-xl overflow-hidden"
        >
          <div className="absolute -top-24 -left-24 w-48 h-48 bg-emerald-500/20 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 -right-24 w-48 h-48 bg-cyan-500/20 rounded-full blur-3xl pointer-events-none" />

          <div className="flex items-center justify-between pb-4 border-b border-gray-800/80">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white leading-tight">Dynamic Entry QR</h3>
                <p className="text-xs text-gray-400">{ticket ? ticket.eventTitle : "AuthenTix gate pass"}</p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 rounded-xl text-gray-400 hover:text-white hover:bg-gray-800/60 transition-colors"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="mt-5 space-y-5">
            {ticket && (
              <div className="text-center text-xs text-gray-400">
                Token ID: <span className="text-emerald-400 font-mono font-bold">#{ticket.tokenId}</span>
                {ticket.venue && <> • {ticket.venue}</>}
              </div>
            )}

            {!canShow ? (
              <div className="flex items-start gap-2.5 p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <p>
                  {!account
                    ? "Connect the wallet that owns this ticket to show its entry QR."
                    : ticket?.status === "USED"
                    ? "This ticket has already been used for entry."
                    : "This ticket is listed for resale. Cancel the listing to use it for entry."}
                </p>
              </div>
            ) : (
              <>
                <div className="relative mx-auto w-64 h-64 rounded-2xl bg-white p-3 flex items-center justify-center">
                  {shown ? (
                    <QRCodeSVG value={JSON.stringify(shown)} size={232} level="M" />
                  ) : (
                    <Loader2 className="w-10 h-10 text-gray-500 animate-spin" />
                  )}
                  {signing && shown && (
                    <div className="absolute inset-0 rounded-2xl bg-white/60 flex items-center justify-center">
                      <Loader2 className="w-8 h-8 text-gray-700 animate-spin" />
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 text-gray-400">
                      <Clock className="w-3.5 h-3.5 text-cyan-400" />
                      Refreshes in
                    </span>
                    <span className="font-mono font-bold text-white">{secondsLeft}s</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-gray-800 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-1000 ease-linear ${
                        secondsLeft <= 5 ? "bg-rose-500" : "bg-gradient-to-r from-emerald-400 to-cyan-400"
                      }`}
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>

                {error && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
                    <AlertCircle className="w-4 h-4 flex-shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  onClick={() => void regenerate()}
                  disabled={signing}
                  className="w-full py-2.5 rounded-xl text-xs font-semibold bg-gray-900 hover:bg-gray-800 text-gray-200 border border-gray-800 flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${signing ? "animate-spin" : ""}`} />
                  Refresh now
                </button>

                <p className="text-[11px] text-gray-500 text-center leading-relaxed">
                  Signed by your wallet with a one-time nonce. Screenshots stop working after 30 seconds, and each code
                  can be scanned only once.
                </p>
              </>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
