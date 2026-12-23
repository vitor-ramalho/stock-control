import { ENQ, parseLastFrame } from "./protocol.ts";
import type { Decimals, Frame } from "./protocol.ts";

export type ScalePortLike = Pick<SerialPort, "readable" | "writable" | "open" | "close"> & EventTarget;

export class ScaleDisconnectedError extends Error {
  constructor() {
    super("scale disconnected");
    this.name = "ScaleDisconnectedError";
  }
}

export interface ScaleReader {
  /** Writes ENQ; resolves with the next parsed frame, or null after waitMs. Rejects with ScaleDisconnectedError. */
  requestFrame(waitMs: number): Promise<Frame | null>;
  close(): Promise<void>;
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

const STALE_MS = 1000;

/** Port must already be open. One pump loop owns the reader lock; requests never read concurrently. */
export function createScaleReader(port: ScalePortLike, decimals: Decimals): ScaleReader {
  if (!port.readable || !port.writable) throw new ScaleDisconnectedError();
  let streamReader = port.readable.getReader();
  const writer = port.writable.getWriter();
  let buffer: Uint8Array = new Uint8Array(0);
  let dead = false;
  let closing = false;
  type Waiter = { resolve: (f: Frame | null) => void; reject: (e: Error) => void; answered: boolean; stale: boolean };
  const state: { waiter: Waiter | null } = { waiter: null }; // object: TS can't see closure writes to a let
  // Replies still owed to abandoned requests (frames are matched to ENQs by order); each expires so a dropped reply can't swallow later ones.
  const staleUntil: number[] = [];
  const markStale = (w: Waiter) => {
    if (w.answered || w.stale) return;
    w.stale = true;
    staleUntil.push(Date.now() + STALE_MS);
  };

  const fail = () => {
    dead = true;
    const w = state.waiter;
    state.waiter = null;
    w?.reject(new ScaleDisconnectedError());
  };
  port.addEventListener("disconnect", fail);

  const pump = (async () => {
    while (!dead && !closing) {
      try {
        const { value, done } = await streamReader.read();
        if (done) break;
        const parsed = parseLastFrame(concat(buffer, value), decimals);
        buffer = parsed.rest;
        if (!parsed.frame) continue;
        while (staleUntil.length && staleUntil[0] < Date.now()) staleUntil.shift();
        if (staleUntil.length) {
          staleUntil.shift(); // reply to an aborted request
        } else if (state.waiter) {
          const w = state.waiter;
          state.waiter = null;
          w.answered = true;
          w.resolve(parsed.frame);
        }
      } catch {
        // Non-fatal stream error (parity/framing/overrun/break): the port hands out a fresh readable. No readable = real loss.
        if (dead || closing || !port.readable) break;
        try {
          streamReader.releaseLock();
          streamReader = port.readable.getReader();
          buffer = new Uint8Array(0);
        } catch {
          break;
        }
      }
    }
    if (!closing) fail();
  })();

  return {
    async requestFrame(waitMs) {
      if (dead) throw new ScaleDisconnectedError();
      const previous = state.waiter;
      if (previous) {
        markStale(previous);
        previous.resolve(null);
      }
      let mine!: Waiter;
      const reply = new Promise<Frame | null>((resolve, reject) => {
        mine = { resolve, reject, answered: false, stale: false };
      });
      state.waiter = mine;
      reply.catch(() => {}); // avoid unhandled rejection if we bail out on the write below
      try {
        await writer.write(new Uint8Array([ENQ]));
      } catch {
        if (state.waiter === mine) state.waiter = null;
        fail();
        throw new ScaleDisconnectedError();
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<null>((resolve) => {
        timer = setTimeout(resolve, waitMs, null);
      });
      try {
        return await Promise.race([reply, timeout]);
      } finally {
        clearTimeout(timer);
        if (state.waiter === mine) state.waiter = null;
        markStale(mine);
      }
    },
    async close() {
      closing = true;
      port.removeEventListener("disconnect", fail);
      dead = true;
      state.waiter?.reject(new ScaleDisconnectedError());
      state.waiter = null;
      await streamReader.cancel().catch(() => {});
      await pump;
      streamReader.releaseLock();
      writer.releaseLock();
      await port.close().catch(() => {});
    },
  };
}

export type ReadResult =
  | { status: "stable"; kg: number }
  | { status: "timeout"; last: Frame | null }
  | { status: "disconnected" }
  | { status: "aborted" };

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (ms <= 0 || signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(t);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const t = setTimeout(done, ms);
    signal?.addEventListener("abort", done);
  });
}

/**
 * Polls ENQ every intervalMs until a stable non-zero frame, timeoutMs, disconnect or abort.
 * ignoreUntilChangedFrom: a stable reading equal to this kg is the previous item still on the scale; it is skipped
 * until a zero frame or a different weight is seen.
 */
export async function readStableWeight(
  reader: Pick<ScaleReader, "requestFrame">,
  opts: { signal?: AbortSignal; onFrame?: (f: Frame) => void; intervalMs?: number; timeoutMs?: number; ignoreUntilChangedFrom?: number; onBlocked?: () => void } = {},
): Promise<ReadResult> {
  const { signal, onFrame, intervalMs = 300, timeoutMs = 10_000, ignoreUntilChangedFrom, onBlocked } = opts;
  let blockedKg = ignoreUntilChangedFrom;
  const start = Date.now();
  let last: Frame | null = null;
  for (;;) {
    if (signal?.aborted) return { status: "aborted" };
    const remaining = timeoutMs - (Date.now() - start);
    if (remaining <= 0) return { status: "timeout", last };
    const tick = Date.now();
    let frame: Frame | null;
    try {
      frame = await reader.requestFrame(Math.min(intervalMs, remaining));
    } catch (e) {
      if (e instanceof ScaleDisconnectedError) return { status: "disconnected" };
      throw e;
    }
    if (signal?.aborted) return { status: "aborted" };
    if (frame) {
      last = frame;
      onFrame?.(frame);
      if (frame.status === "zero") blockedKg = undefined;
      if (frame.status === "stable") {
        if (blockedKg === undefined || frame.kg !== blockedKg) return { status: "stable", kg: frame.kg };
        onBlocked?.();
      }
    }
    await sleep(intervalMs - (Date.now() - tick), signal);
  }
}
