// Maps POST /api/tickets/verify failures to the scanner's red / yellow states.

export type ScanOutcome = 'granted' | 'used' | 'expired' | 'invalid';

export function classifyVerifyError(status: number, message: string): ScanOutcome {
  const m = message.toLowerCase();
  if (status === 409 || m.includes('ticket has already been used')) return 'used';
  if (m.includes('expired')) return 'expired';
  return 'invalid';
}
