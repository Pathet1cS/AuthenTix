"use client";

import { useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { useActiveAccount } from "thirdweb/react";
import {
  X,
  CheckCircle2,
  Loader2,
  Sparkles,
  ShieldCheck,
  ArrowRight,
  Copy,
  Check,
  ExternalLink,
  Ticket,
  Radio,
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
  /** Called after a ticket is minted so the page can refresh the quota. */
  onPurchased?: () => void;
}

type Stage = "idle" | "processing" | "success" | "error";

const STEPS: { id: PurchaseStep; label: string; active: string; done: string; icon: typeof Radio }[] = [
  {
    id: "checking",
    label: "1. Checking ticket limit & availability",
    active: "Confirming you hold fewer than 4 tickets for this event…",
    done: "You can buy this ticket",
    icon: ShieldCheck,
  },
  {
    id: "paying",
    label: "2. Paying the organizer",
    active: "Approve the payment in your wallet and wait for confirmation…",
    done: "Payment confirmed on Optimism Sepolia",
    icon: Wallet,
  },
  {
    id: "minting",
    label: "3. Minting your NFT ticket",
    active: "The platform relayer is minting the ticket to your wallet…",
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

  const handleClose = () => {
    if (stage === "processing") return; // never abandon a payment mid-flight
    onClose();
    setTimeout(() => {
      setStage("idle");
      setStep("checking");
      setResult(null);
      setFailure(null);
      setCopied(false);
    }, 300);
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
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={handleClose}
            className="fixed inset-0 bg-black/80 backdrop-blur-md"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            transition={{ type: "spring", duration: 0.5, bounce: 0.1 }}
            className="relative w-full max-w-lg bg-[#0B0F17]/95 border border-emerald-500/30 rounded-3xl p-6 sm:p-8 shadow-2xl shadow-emerald-950/50 backdrop-blur-xl overflow-hidden z-10"
          >
            <div className="absolute -top-24 -right-24 w-48 h-48 bg-emerald-500/15 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -bottom-24 -left-24 w-48 h-48 bg-cyan-500/15 rounded-full blur-3xl pointer-events-none" />

            {/* Header */}
            <div className="flex items-center justify-between pb-5 border-b border-gray-800/80">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                  <Ticket className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">
                    {stage === "idle" && "Confirm Ticket Purchase"}
                    {stage === "processing" && "Purchasing Ticket"}
                    {stage === "success" && "Ticket Minted!"}
                    {stage === "error" && "Purchase Failed"}
                  </h3>
                  <p className="text-xs text-gray-400">Optimism Sepolia • ERC-721</p>
                </div>
              </div>
              <button
                onClick={handleClose}
                disabled={stage === "processing"}
                className="p-2 rounded-xl text-gray-400 hover:text-white hover:bg-gray-800/60 transition-colors disabled:opacity-40"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* IDLE: order summary */}
            {stage === "idle" && (
              <div className="mt-6 space-y-6">
                <div className="flex gap-4 p-3.5 rounded-2xl bg-gray-900/60 border border-gray-800/80">
                  <Poster src={event.posterUrl} alt={event.title} className="w-20 h-20 rounded-xl object-cover flex-shrink-0" />
                  <div className="flex flex-col justify-center min-w-0">
                    <h4 className="text-sm font-bold text-white truncate">{event.title}</h4>
                    <p className="text-xs text-gray-400 truncate mt-0.5">{event.venue}</p>
                    <p className="text-[11px] text-emerald-400/90 font-mono mt-1">
                      {formatDate(event.eventDate)} • {formatTime(event.eventDate)}
                    </p>
                  </div>
                </div>

                <div className="space-y-3 p-4 rounded-2xl bg-[#07090E]/80 border border-gray-800">
                  <h5 className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Order Breakdown</h5>
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-gray-300">1x NFT Ticket (Face Value)</span>
                    <span className="font-semibold text-white">
                      {isFree ? "Free" : `${formatEth(event.ticketPriceEth)} ETH`}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-gray-300">Minting gas</span>
                    <span className="font-semibold text-emerald-400">Paid by platform</span>
                  </div>
                  {!isFree && (
                    <div className="flex justify-between items-center text-sm">
                      <span className="text-gray-300">Payment network fee</span>
                      <span className="text-xs text-gray-400">Paid from your wallet</span>
                    </div>
                  )}
                  <div className="pt-3 border-t border-gray-800 flex justify-between items-center">
                    <span className="text-sm font-bold text-white">Total</span>
                    <span className="text-lg font-black text-emerald-400">
                      {isFree ? "Free" : `${formatEth(event.ticketPriceEth)} ETH`}
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-cyan-500/5 border border-cyan-500/20 text-xs text-cyan-300">
                  <ShieldCheck className="w-4 h-4 text-cyan-400 mt-0.5 flex-shrink-0" />
                  <p>
                    {isFree
                      ? "Free ticket: no payment needed. "
                      : `Your wallet sends ${formatEth(event.ticketPriceEth)} ETH straight to the organizer${
                          event.payeeWallet ? ` (${shortAddress(event.payeeWallet)})` : ""
                        }. `}
                    Limit: 4 tickets per wallet. Resale is capped at {formatEth(event.maxResalePriceEth)} ETH by the
                    smart contract.
                  </p>
                </div>

                {signedIn ? (
                  <div className="flex gap-3 pt-2">
                    <button
                      onClick={handleClose}
                      className="flex-1 py-3.5 px-4 rounded-xl text-sm font-semibold text-gray-400 hover:text-white bg-gray-900 hover:bg-gray-800 border border-gray-800 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleStart}
                      className="flex-[2] py-3.5 px-4 rounded-xl text-sm font-bold text-black bg-gradient-to-r from-emerald-400 via-cyan-400 to-emerald-400 hover:brightness-110 active:scale-[0.99] shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 transition-all"
                    >
                      <Sparkles className="w-4 h-4 fill-black" />
                      <span>{isFree ? "Claim Free Ticket" : "Pay & Mint Ticket"}</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3 pt-2 text-center">
                    <p className="text-xs text-gray-400">Sign in with your wallet to buy this ticket.</p>
                    <WalletButton />
                  </div>
                )}
              </div>
            )}

            {/* PROCESSING */}
            {stage === "processing" && (
              <div className="mt-6 space-y-6 text-center py-4">
                <div className="relative mx-auto w-24 h-24 flex items-center justify-center">
                  <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ repeat: Infinity, duration: 4, ease: "linear" }}
                    className="absolute inset-0 rounded-full border-2 border-dashed border-emerald-500/40"
                  />
                  <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-emerald-500/20 to-cyan-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
                    <Loader2 className="w-8 h-8 animate-spin" />
                  </div>
                </div>
                <p className="text-xs text-gray-400">Keep this window open until the ticket is minted.</p>

                <div className="space-y-3 text-left p-4 rounded-2xl bg-[#07090E] border border-gray-800/80">
                  {steps.map((s, i) => {
                    const done = i < stepIndex;
                    const current = i === stepIndex;
                    const Icon = s.icon;
                    return (
                      <div key={s.id} className="flex items-center gap-3">
                        <div
                          className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                            done
                              ? "bg-emerald-500 text-black"
                              : current
                              ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500 animate-pulse"
                              : "bg-gray-800 text-gray-500"
                          }`}
                        >
                          {done ? <Check className="w-4 h-4" /> : <Icon className="w-3.5 h-3.5" />}
                        </div>
                        <div className="flex-1">
                          <p className={`text-xs font-semibold ${done || current ? "text-white" : "text-gray-500"}`}>
                            {s.label}
                          </p>
                          <p className="text-[11px] text-gray-500">{done ? s.done : current ? s.active : "Waiting…"}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* SUCCESS */}
            {stage === "success" && result && (
              <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="mt-6 space-y-6 text-center">
                <div className="mx-auto w-20 h-20 rounded-full bg-gradient-to-tr from-emerald-500 to-cyan-400 p-0.5 flex items-center justify-center shadow-xl shadow-emerald-500/30">
                  <div className="w-full h-full rounded-full bg-[#0B0F17] flex items-center justify-center text-emerald-400">
                    <CheckCircle2 className="w-10 h-10" />
                  </div>
                </div>
                <div className="space-y-1">
                  <h4 className="text-xl font-black text-white tracking-tight">Mint Successful!</h4>
                  <p className="text-xs text-gray-400">Your NFT ticket is in your wallet.</p>
                </div>

                <div className="p-4 rounded-2xl bg-[#07090E] border border-emerald-500/30 text-left space-y-3">
                  <div className="flex justify-between items-center pb-2 border-b border-gray-800">
                    <span className="text-xs text-gray-400">NFT Token ID</span>
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-400 font-mono font-bold text-sm border border-emerald-500/30">
                      #{result.tokenId}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-xs text-gray-400">Mint Transaction</span>
                    <div className="flex items-center gap-1.5">
                      <a
                        href={explorerTxUrl(result.txHash)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-mono text-gray-200 hover:text-emerald-400 inline-flex items-center gap-1"
                      >
                        {shortAddress(result.txHash)}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      <button onClick={copyTxHash} className="p-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300" title="Copy Tx Hash">
                        {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 pt-2">
                  <button
                    onClick={handleClose}
                    className="flex-1 py-3 px-4 rounded-xl text-xs font-semibold text-gray-400 hover:text-white bg-gray-900 hover:bg-gray-800 border border-gray-800 transition-colors"
                  >
                    Close
                  </button>
                  <Link
                    href="/my-tickets"
                    onClick={handleClose}
                    className="flex-1 py-3 px-4 rounded-xl text-xs font-bold text-black bg-gradient-to-r from-emerald-400 to-cyan-400 hover:brightness-110 flex items-center justify-center gap-2"
                  >
                    <span>View My Tickets</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </motion.div>
            )}

            {/* ERROR */}
            {stage === "error" && failure && (
              <div className="mt-6 space-y-5">
                <div className="flex items-start gap-3 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30">
                  <AlertTriangle className="w-5 h-5 text-rose-400 flex-shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-rose-200">{failure.message}</p>
                    {failure.paymentTxHash ? (
                      <p className="text-xs text-rose-200/80">
                        Your payment went through but the ticket was not minted. It has been flagged for an admin to
                        mint or refund. Keep this payment hash:{" "}
                        <a
                          href={explorerTxUrl(failure.paymentTxHash)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono underline break-all"
                        >
                          {failure.paymentTxHash}
                        </a>
                      </p>
                    ) : (
                      <p className="text-xs text-rose-200/80">
                        {failure.step === "paying"
                          ? "The payment did not complete. If your wallet shows it as sent, do not pay again: contact the organizer with its transaction hash."
                          : "No payment was taken."}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex gap-3">
                  <button
                    onClick={handleClose}
                    className="flex-1 py-3 px-4 rounded-xl text-xs font-semibold text-gray-300 bg-gray-900 hover:bg-gray-800 border border-gray-800"
                  >
                    Close
                  </button>
                  {!failure.paymentTxHash && (
                    <button
                      onClick={() => setStage("idle")}
                      className="flex-1 py-3 px-4 rounded-xl text-xs font-bold text-black bg-gradient-to-r from-emerald-400 to-cyan-400"
                    >
                      Try Again
                    </button>
                  )}
                </div>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
