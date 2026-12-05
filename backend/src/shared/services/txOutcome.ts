/**
 * The relayer broadcast a transaction but could not confirm it. It may still be
 * mined, so it must not be sent again: record `txHash` for recovery instead (AUDIT-05).
 */
export class TxOutcomeUnknownError extends Error {
  readonly statusCode = 502;
  constructor(
    readonly txHash: string,
    readonly cause?: unknown,
  ) {
    super(`Relayer transaction ${txHash} was sent but its outcome is unknown`);
    this.name = 'TxOutcomeUnknownError';
  }
}

export function isTxOutcomeUnknown(error: unknown): error is TxOutcomeUnknownError {
  return error instanceof TxOutcomeUnknownError;
}
