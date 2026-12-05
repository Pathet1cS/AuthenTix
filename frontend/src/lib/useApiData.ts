'use client';

import { useCallback, useEffect, useState } from 'react';

type Settled<T> = { key: string; data: T | null; error: string | null };

/**
 * Loads data with `load`, re-running when `deps` (primitives) change or
 * `reload()` is called. Keeps the last data while a reload is in flight.
 */
export function useApiData<T>(
  load: (signal: AbortSignal) => Promise<T>,
  deps: unknown[],
  enabled = true,
) {
  const [nonce, setNonce] = useState(0);
  const [settled, setSettled] = useState<Settled<T>>({ key: '', data: null, error: null });
  const key = JSON.stringify([...deps, nonce]);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    load(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setSettled({ key, data, error: null });
      },
      (err) => {
        if (controller.signal.aborted) return;
        setSettled((prev) => ({
          key,
          data: prev.data,
          error: err instanceof Error ? err.message : 'Failed to load data',
        }));
      },
    );
    return () => controller.abort();
    // `key` captures deps and reloads; `load` is a fresh closure every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return {
    data: settled.data,
    error: settled.key === key ? settled.error : null,
    loading: enabled && settled.key !== key,
    reload,
  };
}
