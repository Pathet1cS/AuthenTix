"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useActiveAccount } from "thirdweb/react";
import {
  X,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Copy,
  Check,
  ExternalLink,
  Ticket,
  FileCheck2,
  Wallet,
  AlertTriangle,
} from "lucide-react";
import type { EventView } from "@/lib/views";
import { useAuth } from "@/components/auth/AuthProvider";
import { WalletButton } from "@/components/auth/WalletButton";
import { Poster } from "@/components/ui/PageState";
import { getPurchaseEligibility, purchaseTicket } from "@/lib/api/endpoints";
import { sendPayment } from "@/lib/chain";
import { PaidNotMintedError, runPurchase, type PurchaseStep } from "@/lib/purchase";
import { errorMessage, explorerTxUrl, formatDate, formatEth, formatTime, shortAddress } from "@/lib/format";

interface PurchaseTicketModalProps {
  isOpen: boolean;
  onClose: () => void;
  event: EventView;
  onPurchased?: () => void;
}

type Stage = "idle" | "processing" | "success" | "error";

const STEPS: { id: PurchaseStep; label: string; active: string; done: string; icon: typeof ShieldCheck }[] = [
  {
    id: "checking",
    label: "1. Checking ticket limit & availability",
    active: "Confirming you hold fewer than 4 tickets for this event...",
    done: "Eligible to purchase",
    icon: ShieldCheck,
  },
  {
    id: "paying",
    label: "2. Paying the organizer",
    active: "Approve the payment in your wallet and wait for confirmation...",
    done: "Payment confirmed on-chain",
    icon: Wallet,
  },
  {
    id: "minting",
    label: "3. Minting your ERC-721 ticket",
    active: "The platform relayer is minting the pass to your wallet...",
    done: "Ticket minted",
    icon: FileCheck2,
  },
];

export function PurchaseTicketModal({ isOpen, onClose, event, onPurchased }: PurchaseTicketModalProps) {
  const { session } = useAuth();
  const account = useActiveAccount();
  const [stage, setStage] = useState<Stage>("idle");
  const [step, setStep] = useState<PurchaseStep>("checking");
  const [result, setResult] = useState<{ tokenId: string; txHash: string } | null>(null);
  const [failure, setFailure] = useState<{ message: string; paymentTxHash?: string; step: PurchaseStep } | null>(null);
  const [copied, setCopied] = useState(false);

  const isFree = event.ticketPriceEth <= 0;
  const signedIn = Boolean(session && account);

  const handleClose = () => {
    if (stage === "processing") return;
    onClose();
    setTimeout(() => {
      setStage("idle");
      setStep("checking");
      setResult(null);
      setFailure(null);
      setCopied(false);
    }, 150);
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && stage !== "processing") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, stage, onClose]);

  const handleStart = async () => {
    if (!session || !account) return;
    setStage("processing");
    setFailure(null);
    let lastStep: PurchaseStep = "checking";
    try {
      const minted = await runPurchase(
        event.id,
        {
          checkEligibility: (id) => getPurchaseEligibility(session.token, id),
          pay: (to, price) => sendPayment(account, to, price),
          purchase: (body) => purchaseTicket(session.token, body),
        },
        (s) => {
          lastStep = s;
          setStep(s);
        }
      );
      setResult({ tokenId: minted.tokenId, txHash: minted.txHash });
      setStage("success");
      onPurchased?.();
    } catch (err) {
      setFailure({
        message: errorMessage(err, "Purchase failed"),
        paymentTxHash: err instanceof PaidNotMintedError ? err.paymentTxHash : undefined,
        step: lastStep,
      });
      setStage("error");
    }
  };

  const copyTxHash = () => {
    if (!result) return;
    navigator.clipboard.writeText(result.txHash);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const steps = isFree ? STEPS.filter((s) => s.id !== "paying") : STEPS;
  const stepIndex = steps.findIndex((s) => s.id === step);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
      <div
        onClick={handleClose}
        className="fixed inset-0 bg-[#07060c]/80 backdrop-blur-sm"
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="purchase-modal-title"
        className="relative w-full max-w-lg bg-[#100e1b] border border-white/28 rounded-[4px] p-6 shadow-2xl overflow-hidden z-10"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-white/14">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-[2px] bg-[#d8f658] text-[#07060c] flex items-center justify-center">
              <Ticket className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h3 id="purchase-modal-title" className="font-display text-base font-extrabold uppercase text-[#f7f6fa]">
                {stage === "idle" && "Confirm Ticket Purchase"}
                {stage === "processing" && "Purchasing Ticket"}
                {stage === "success" && "Ticket Minted"}
                {stage === "error" && "Purchase Failed"}
              </h3>
              <p className="font-mono text-[11px] uppercase tracking-[0.05em] text-[#9d9bb5]">
                ERC-721 Event Pass
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={stage === "processing"}
            className="w-9 h-9 rounded-[2px] border border-white/14 text-[#d4d2e3] hover:text-[#d8f658] hover:border-[#d8f658] inline-flex items-center justify-center transition-colors disabled:opacity-40"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* IDLE: order summary */}
        {stage === "idle" && (
          <div className="mt-5 space-y-5">
            <div className="flex gap-3.5 p-3 rounded-[2px] bg-[#07060c] border border-white/14">
              <Poster
                src={event.posterUrl}
                alt={event.title}
                className="w-20 h-20 rounded-[2px] object-cover shrink-0"
              />
              <div className="flex flex-col justify-center min-w-0">
                <h4 className="font-display text-sm font-extrabold text-[#f7f6fa] truncate">{event.title}</h4>
                <p className="text-xs text-[#d4d2e3] truncate mt-0.5">{event.venue}</p>
                <p className="font-mono text-[11px] text-[#43cae8] mt-1">
                  {formatDate(event.eventDate)} · {formatTime(event.eventDate)}
                </p>
              </div>
            </div>

            <div className="space-y-2.5 p-4 rounded-[2px] bg-[#07060c] border border-white/14">
              <h5 className="font-mono text-[11px] font-semibold text-[#9d9bb5] uppercase tracking-[0.06em]">
                Order Breakdown
              </h5>
              <div className="flex justify-between items-center text-sm">
                <span className="text-[#d4d2e3]">1x ERC-721 Ticket (Face Value)</span>
                <span className="font-mono font-semibold text-[#f7f6fa] tabular-nums">
                  {isFree ? "Free" : `${formatEth(event.ticketPriceEth)} ETH`}
                </span>
              </div>
              <div className="flex justify-between items-center text-sm">
                <span className="text-[#d4d2e3]">Minting gas</span>
                <span className="font-mono text-xs font-semibold text-[#4ade80]">Paid by platform</span>
              </div>
              {!isFree && (
                <div className="flex justify-between items-center text-sm">
                  <span className="text-[#d4d2e3]">Payment network fee</span>
                  <span className="font-mono text-xs text-[#9d9bb5]">Paid from your wallet</span>
                </div>
              )}
              <div className="pt-3 border-t border-white/14 flex justify-between items-center">
                <span className="font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#f7f6fa]">Total</span>
                <span className="font-mono text-lg font-semibold text-[#d8f658] tabular-nums">
                  {isFree ? "Free" : `${formatEth(event.ticketPriceEth)} ETH`}
                </span>
              </div>
            </div>

            <div className="flex items-start gap-2.5 p-3 rounded-[2px] bg-[#07060c] border border-[#43cae8]/35 text-xs text-[#d4d2e3]">
              <ShieldCheck className="w-4 h-4 text-[#43cae8] mt-0.5 shrink-0" aria-hidden="true" />
              <p>
                {isFree
                  ? "Free ticket: no payment needed. "
                  : `Your wallet sends ${formatEth(event.ticketPriceEth)} ETH directly to the organizer${
                      event.payeeWallet ? ` (${shortAddress(event.payeeWallet)})` : ""
                    }. `}
                Limit: 4 tickets per wallet. Resale is capped at {formatEth(event.maxResalePriceEth)} ETH by the
                smart contract.
              </p>
            </div>

            {signedIn ? (
              <div className="flex gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleClose}
                  className="flex-1 min-h-[44px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#d4d2e3] hover:text-[#f7f6fa] bg-[#07060c] border border-white/25 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleStart}
                  className="flex-[2] min-h-[44px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#07060c] bg-[#d8f658] hover:bg-[#c5e83a] flex items-center justify-center gap-2 transition-colors"
                >
                  <span>{isFree ? "Claim Free Ticket" : "Pay & Mint Ticket"}</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 pt-2 text-center">
                <p className="text-xs text-[#d4d2e3]">Sign in with your wallet to buy this ticket.</p>
                <WalletButton />
              </div>
            )}
          </div>
        )}

        {/* PROCESSING */}
        {stage === "processing" && (
          <div className="mt-5 space-y-5 py-2">
            <div className="flex items-center gap-3 p-4 rounded-[2px] bg-[#07060c] border border-[#d8f658]/40">
              <Loader2 className="w-6 h-6 text-[#d8f658] animate-spin shrink-0" aria-hidden="true" />
              <p className="text-xs text-[#d4d2e3]">
                Keep this window open until the ticket is minted to your wallet.
              </p>
            </div>

            <div className="space-y-3 text-left p-4 rounded-[2px] bg-[#07060c] border border-white/14">
              {steps.map((s, i) => {
                const done = i < stepIndex;
                const current = i === stepIndex;
                const Icon = s.icon;
                return (
                  <div key={s.id} className="flex items-start gap-3">
                    <div
                      className={`w-7 h-7 rounded-[2px] flex items-center justify-center shrink-0 border ${
                        done
                          ? "bg-[#d8f658] text-[#07060c] border-[#d8f658]"
                          : current
                          ? "bg-[#171426] text-[#43cae8] border-[#43cae8]"
                          : "bg-[#100e1b] text-[#9d9bb5] border-white/14"
                      }`}
                    >
                      {done ? <Check className="w-4 h-4" aria-hidden="true" /> : <Icon className="w-3.5 h-3.5" aria-hidden="true" />}
                    </div>
                    <div className="flex-1">
                      <p className={`font-mono text-xs font-semibold ${done || current ? "text-[#f7f6fa]" : "text-[#9d9bb5]"}`}>
                        {s.label}
                      </p>
                      <p className="text-[11px] text-[#9d9bb5] mt-0.5">
                        {done ? s.done : current ? s.active : "Waiting..."}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* SUCCESS */}
        {stage === "success" && result && (
          <div className="mt-5 space-y-5 text-center">
            <div className="mx-auto w-14 h-14 rounded-[2px] bg-[#4ade80]/15 border border-[#4ade80]/50 flex items-center justify-center text-[#4ade80]">
              <CheckCircle2 className="w-8 h-8" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h4 className="font-display text-xl font-extrabold uppercase text-[#f7f6fa]">Mint Successful</h4>
              <p className="text-xs text-[#d4d2e3]">Your ERC-721 ticket is in your wallet.</p>
            </div>

            <div className="p-4 rounded-[2px] bg-[#07060c] border border-[#d8f658]/40 text-left space-y-3">
              <div className="flex justify-between items-center pb-2.5 border-b border-white/14">
                <span className="font-mono text-xs uppercase text-[#9d9bb5]">Token ID</span>
                <span className="px-2 py-0.5 rounded-[2px] bg-[#d8f658] text-[#07060c] font-mono font-semibold text-sm">
                  #{result.tokenId}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="font-mono text-xs uppercase text-[#9d9bb5]">Mint Tx</span>
                <div className="flex items-center gap-1.5">
                  <a
                    href={explorerTxUrl(result.txHash)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-mono text-[#43cae8] hover:underline inline-flex items-center gap-1"
                  >
                    {shortAddress(result.txHash)}
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    onClick={copyTxHash}
                    className="p-1.5 rounded-[2px] bg-[#100e1b] border border-white/14 hover:border-[#d8f658] text-[#d4d2e3]"
                    aria-label="Copy transaction hash"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-[#4ade80]" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-1">
              <button
                type="button"
                onClick={handleClose}
                className="flex-1 min-h-[44px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#d4d2e3] hover:text-[#f7f6fa] bg-[#07060c] border border-white/25 transition-colors"
              >
                Close
              </button>
              <Link
                href="/my-tickets"
                onClick={handleClose}
                className="flex-1 min-h-[44px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#07060c] bg-[#d8f658] hover:bg-[#c5e83a] flex items-center justify-center transition-colors"
              >
                View My Tickets
              </Link>
            </div>
          </div>
        )}

        {/* ERROR */}
        {stage === "error" && failure && (
          <div className="mt-5 space-y-5">
            <div className="flex items-start gap-3 p-4 rounded-[2px] bg-[#f87171]/10 border border-[#f87171]/45">
              <AlertTriangle className="w-5 h-5 text-[#f87171] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#f7f6fa]">{failure.message}</p>
                {failure.paymentTxHash ? (
                  <p className="text-xs text-[#d4d2e3]">
                    Your payment went through but the ticket was not minted. It has been flagged for an admin to
                    mint or refund. Keep this payment hash:{" "}
                    <a
                      href={explorerTxUrl(failure.paymentTxHash)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono text-[#43cae8] underline break-all"
                    >
                      {failure.paymentTxHash}
                    </a>
                  </p>
                ) : (
                  <p className="text-xs text-[#d4d2e3]">
                    {failure.step === "paying"
                      ? "The payment did not complete. If your wallet shows it as sent, do not pay again: contact the organizer with its transaction hash."
                      : "No payment was taken."}
                  </p>
                )}
              </div>
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={handleClose}
                className="flex-1 min-h-[44px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#d4d2e3] bg-[#07060c] border border-white/25"
              >
                Close
              </button>
              {!failure.paymentTxHash && (
                <button
                  type="button"
                  onClick={() => setStage("idle")}
                  className="flex-1 min-h-[44px] px-4 rounded-[2px] font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#07060c] bg-[#d8f658] hover:bg-[#c5e83a]"
                >
                  Try Again
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
