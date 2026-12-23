'use client';

import { useCallback, useEffect, useState } from 'react';
import { readStableWeight, type ScaleReader } from '@/lib/scale/reader';
import { markScaleDisconnected } from '@/hooks/use-scale-connection';
import { useScaleStore } from '@/store/scale';

export type ScaleReadPhase =
  | { name: 'waiting' | 'remove' | 'unstable' | 'negative' | 'overload' | 'timeout' | 'disconnected' }
  | { name: 'stable'; kg: number };

/** One stable-weight read for the capture dialog. `reread` (F2) starts a new one. Aborts on unmount. */
export function useScaleRead(reader: ScaleReader | null, active: boolean) {
  const [phase, setPhase] = useState<ScaleReadPhase>({ name: reader ? 'waiting' : 'disconnected' });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!active || !reader) return;
    const ctl = new AbortController();
    useScaleStore.getState().simulatorPort?.resetRead();
    void readStableWeight(reader, {
      signal: ctl.signal,
      ignoreUntilChangedFrom: useScaleStore.getState().lastConfirmedKg ?? undefined,
      onBlocked: () => setPhase({ name: 'remove' }),
      onFrame: (f) => {
        if (f.status === 'zero') setPhase({ name: 'waiting' });
        else if (f.status === 'negative' || f.status === 'overload') setPhase({ name: f.status });
        else if (f.status === 'unstable' || f.status === 'invalid') setPhase({ name: 'unstable' });
      },
    }).then((r) => {
      if (r.status === 'stable') setPhase({ name: 'stable', kg: r.kg });
      else if (r.status === 'timeout') setPhase({ name: 'timeout' });
      else if (r.status === 'disconnected') {
        setPhase({ name: 'disconnected' });
        void markScaleDisconnected();
      }
    });
    return () => ctl.abort();
  }, [active, reader, nonce]);

  const reread = useCallback(() => {
    setPhase({ name: 'waiting' });
    setNonce((n) => n + 1);
  }, []);

  // No reader while active = the scale went away (e.g. during sleep): offer "Digitar peso" / "Repetir".
  const effective: ScaleReadPhase = active && !reader ? { name: 'disconnected' } : phase;
  return { phase: effective, reread };
}
