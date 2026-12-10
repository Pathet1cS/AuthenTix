"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { useActiveAccount } from "thirdweb/react";
import { X, RefreshCw, ShieldCheck, Clock, AlertCircle, Loader2, Copy, Check, Pause, Play } from "lucide-react";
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
  const [paused, setPaused] = useState(false);
  const [copied, setCopied] = useState(false);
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

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !canShow) return;
    const first = setTimeout(() => void regenerate(), 0);
    const timer = setInterval(() => {
      if (paused) return;
      const t = Date.now();
      setNow(t);
      const p = payloadRef.current;
      if (!p || p.tokenId !== tokenId || p.expiresAt - Math.floor(t / 1000) <= 2) void regenerate();
    }, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [isOpen, canShow, tokenId, paused, regenerate]);

  const shown = payload && payload.tokenId === tokenId ? payload : null;
  const secondsLeft = shown ? Math.max(0, shown.expiresAt - Math.floor(now / 1000)) : 0;

  const handleCopyPayload = () => {
    if (!shown) return;
    navigator.clipboard.writeText(JSON.stringify(shown));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!isOpen) return null;

  const progressPercent = (secondsLeft / QR_VALIDITY_SECONDS) * 100;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
      <div
        onClick={onClose}
        className="fixed inset-0 bg-[#07060c]/80 backdrop-blur-sm"
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dynamic-qr-title"
        className="relative z-10 w-full max-w-md bg-[#100e1b] border border-white/28 rounded-[4px] p-6 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between pb-4 border-b border-white/14">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-[2px] bg-[#d8f658] text-[#07060c] flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h3 id="dynamic-qr-title" className="font-display text-base font-extrabold uppercase text-[#f7f6fa] leading-tight">
                30-Second Entry QR
              </h3>
              <p className="text-xs text-[#d4d2e3] truncate max-w-[240px]">
                {ticket ? ticket.eventTitle : "AuthenTix gate pass"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-[2px] border border-white/14 text-[#d4d2e3] hover:text-[#d8f658] hover:border-[#d8f658] inline-flex items-center justify-center transition-colors"
            aria-label="Close Entry QR modal"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          {ticket && (
            <div className="text-center font-mono text-xs text-[#9d9bb5]">
              TOKEN <span className="text-[#d8f658] font-semibold">#{ticket.tokenId}</span>
              {ticket.venue && <> · {ticket.venue}</>}
            </div>
          )}

          {!canShow ? (
            <div className="flex items-start gap-2.5 p-4 rounded-[2px] bg-[#07060c] border border-[#fbbf24]/45 text-xs text-[#fbbf24]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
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
              {/* Stark white optical QR frame for dark-venue scanners */}
              <div className="relative mx-auto w-64 h-64 rounded-[2px] bg-white p-3.5 flex items-center justify-center">
                {shown ? (
                  <QRCodeSVG value={JSON.stringify(shown)} size={228} level="M" />
                ) : (
                  <Loader2 className="w-8 h-8 text-[#07060c] animate-spin" aria-hidden="true" />
                )}
                {signing && shown && (
                  <div className="absolute inset-0 bg-white/70 flex items-center justify-center">
                    <Loader2 className="w-8 h-8 text-[#07060c] animate-spin" aria-hidden="true" />
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between font-mono text-xs tabular-nums">
                  <span className="flex items-center gap-1.5 text-[#d4d2e3]">
                    <Clock className="w-3.5 h-3.5 text-[#43cae8]" aria-hidden="true" />
                    {paused ? "Rotation paused" : "Refreshes in"}
                  </span>
                  <span className="font-semibold text-[#f7f6fa]">{secondsLeft}s</span>
                </div>
                <div className="w-full h-1.5 bg-[#07060c] border border-white/14 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-500 ease-linear ${
                      secondsLeft <= 10 ? "bg-[#fbbf24]" : "bg-[#43cae8]"
                    }`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>

              {error && (
                <div className="flex items-start gap-2 p-3 rounded-[2px] bg-[#f87171]/10 border border-[#f87171]/45 text-xs text-[#f87171]">
                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setPaused((p) => !p)}
                  className="min-h-[44px] px-3 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#07060c] hover:border-[#d8f658] hover:text-[#d8f658] text-[#f7f6fa] border border-white/25 flex items-center justify-center gap-1.5 transition-colors"
                >
                  {paused ? <Play className="w-3.5 h-3.5" aria-hidden="true" /> : <Pause className="w-3.5 h-3.5" aria-hidden="true" />}
                  {paused ? "Resume" : "Pause"}
                </button>
                <button
                  type="button"
                  onClick={handleCopyPayload}
                  disabled={!shown}
                  className="min-h-[44px] px-3 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] bg-[#d8f658] hover:bg-[#c5e83a] text-[#07060c] flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45"
                >
                  {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                  {copied ? "Copied" : "Copy JSON"}
                </button>
              </div>

              <button
                type="button"
                onClick={() => void regenerate()}
                disabled={signing}
                className="w-full min-h-[40px] rounded-[2px] font-mono text-xs uppercase tracking-[0.06em] bg-[#171426] hover:bg-[#211d36] text-[#d4d2e3] border border-white/14 flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${signing ? "animate-spin" : ""}`} aria-hidden="true" />
                Refresh Signature Now
              </button>

              <p className="font-mono text-[11px] text-[#9d9bb5] text-center leading-relaxed">
                Signed by your wallet with a one-time nonce. Screenshots expire after 30 seconds and each code scans once.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
