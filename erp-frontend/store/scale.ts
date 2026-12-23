import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_SCALE_CONFIG, parseScaleConfig, type ScaleConfig } from '@/lib/scale/config';
import type { ScaleReader } from '@/lib/scale/reader';
import type { SimulatorPort } from '@/lib/scale/simulator';

export type ScaleStatus = 'unsupported' | 'off' | 'no-port' | 'connecting' | 'connected' | 'disconnected' | 'error-busy';

// Config is per PC (localStorage). Runtime fields are never persisted; the connection itself lives in
// hooks/use-scale-connection.
interface ScaleStore {
  config: ScaleConfig;
  status: ScaleStatus;
  reader: ScaleReader | null;
  portLabel: string | null;
  simulatorPort: SimulatorPort | null; // for resetRead() at the start of each read
  lastConfirmedKg: number | null; // previous scale weighing, so the same item still on the pan is not confirmed twice
  setConfig: (config: ScaleConfig) => void;
}

export const useScaleStore = create<ScaleStore>()(
  persist(
    (set) => ({
      config: DEFAULT_SCALE_CONFIG,
      status: 'off',
      reader: null,
      portLabel: null,
      simulatorPort: null,
      lastConfirmedKg: null,
      setConfig: (config) => set({ config }),
    }),
    {
      name: 'pos-scale-config',
      partialize: (s) => ({ config: s.config }),
      // localStorage is untrusted: anything that fails the schema falls back to defaults
      merge: (persisted, current) => ({
        ...current,
        config: parseScaleConfig((persisted as { config?: unknown } | null)?.config),
      }),
    }
  )
);
