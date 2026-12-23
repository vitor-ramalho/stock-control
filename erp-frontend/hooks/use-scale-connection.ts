'use client';

import { useEffect } from 'react';
import { isSerialSupported, type ScaleConfig } from '@/lib/scale/config';
import { createScaleReader, type ScalePortLike } from '@/lib/scale/reader';
import { createSimulatorPort, type SimulatorSettings } from '@/lib/scale/simulator';
import { useScaleStore, type ScaleStatus } from '@/store/scale';


const store = useScaleStore;
const set = (patch: Partial<ReturnType<typeof store.getState>>) => store.setState(patch);

let generation = 0; // a newer connect()/close supersedes an in-flight one
let current: { port: ScalePortLike; onDisconnect: () => void } | null = null;
let realPort: SerialPort | null = null;

// Reads the live config at every ENQ, so editing the simulator in the dialog applies without reconnecting.
const liveSimulatorSettings: SimulatorSettings = {
  get weightKg() { return store.getState().config.simulator.weightKg; },
  get unstableReads() { return store.getState().config.simulator.unstableReads; },
  get mode() { return store.getState().config.simulator.mode; },
};

const hex = (n: number) => n.toString(16).padStart(4, '0');
const labelOf = (info: SerialPortInfo) =>
  info.usbVendorId !== undefined ? `${hex(info.usbVendorId)}:${hex(info.usbProductId ?? 0)}` : 'Porta serial';

/** Releases the reader and the port; leaves `status` to the caller. */
async function release() {
  generation++;
  const { reader } = store.getState();
  if (current) current.port.removeEventListener('disconnect', current.onDisconnect);
  current = null;
  realPort = null;
  set({ reader: null, portLabel: null, simulatorPort: null });
  await reader?.close();
}

/** Cable pulled / stream died: free everything, chip goes red. Safe to call more than once. */
export async function markScaleDisconnected() {
  if (!current) return;
  await release();
  set({ status: 'disconnected' });
}

function pickPort(ports: SerialPort[], config: ScaleConfig): SerialPort | null {
  if (config.port) {
    const { usbVendorId, usbProductId } = config.port;
    return ports.find((p) => {
      const i = p.getInfo();
      return i.usbVendorId === usbVendorId && i.usbProductId === usbProductId;
    }) ?? null;
  }
  return ports.length === 1 ? ports[0] : null; // no vid/pid known: only unambiguous when exactly one is granted
}

/** (Re)connects according to the saved config. `explicitPort` comes from the picker click. */
export async function connectScale(explicitPort?: SerialPort) {
  await release();
  const gen = generation;
  const { config } = store.getState();
  const fail = (status: ScaleStatus) => gen === generation && set({ status });

  if (config.protocol === 'off') return fail('off');
  let port: ScalePortLike;
  let label: string;
  let sim = null;
  if (config.protocol === 'simulator') {
    if (!(process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_SCALE_SIMULATOR === '1')) return fail('off');
    sim = createSimulatorPort(liveSimulatorSettings);
    port = sim;
    label = 'Simulador';
  } else {
    if (!isSerialSupported() || !navigator.serial) return fail('unsupported');
    set({ status: 'connecting' });
    const real = explicitPort ?? pickPort(await navigator.serial.getPorts(), config);
    if (gen !== generation) return;
    if (!real) return fail('no-port');
    port = real;
    label = labelOf(real.getInfo());
    realPort = real;
  }

  set({ status: 'connecting' });
  try {
    await port.open({
      baudRate: config.baudRate,
      dataBits: config.dataBits,
      parity: config.parity,
      stopBits: config.stopBits,
    });
  } catch {
    // any open() rejection is "busy/unavailable" (the DOMException name is unconfirmed)
    realPort = null;
    return fail('error-busy');
  }
  if (gen !== generation) {
    await port.close().catch(() => {});
    return;
  }
  const reader = createScaleReader(port, config.decimals);
  const onDisconnect = () => void markScaleDisconnected();
  port.addEventListener('disconnect', onDisconnect);
  current = { port, onDisconnect };
  set({ status: 'connected', reader, portLabel: label, simulatorPort: sim });
}

/** Must run inside a click handler: requestPort needs the user gesture. */
export async function selectScalePort() {
  if (!navigator.serial) return;
  let port: SerialPort;
  try {
    port = await navigator.serial.requestPort();
  } catch {
    return; // picker dismissed
  }
  const { usbVendorId, usbProductId } = port.getInfo();
  const { config, setConfig } = store.getState();
  setConfig({
    ...config,
    port: usbVendorId !== undefined && usbProductId !== undefined ? { usbVendorId, usbProductId } : undefined,
  });
  await connectScale(port);
}

export async function forgetScalePort() {
  const port = realPort;
  await release();
  await port?.forget?.().catch(() => {});
  const { config, setConfig } = store.getState();
  setConfig({ ...config, port: undefined });
  set({ status: 'no-port' });
}

/** Mount once in /pos: connects on mount, reopens on a serial `connect` event, closes on unmount (AC3, 12, 19). */
export function useScaleConnection() {
  useEffect(() => {
    void connectScale();
    const serial = typeof navigator !== 'undefined' ? navigator.serial : undefined;
    const onConnect = () => {
      const s = store.getState().status;
      if (s === 'disconnected' || s === 'no-port') void connectScale();
    };
    serial?.addEventListener('connect', onConnect);
    return () => {
      serial?.removeEventListener('connect', onConnect);
      void release();
      set({ status: 'off' });
    };
  }, []);
}
