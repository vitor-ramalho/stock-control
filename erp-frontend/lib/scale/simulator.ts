import { ENQ, encodeFrame } from "./protocol.ts";
import type { ScalePortLike } from "./reader.ts";

export type SimulatorMode =
  | "normal"
  | "never-stable"
  | "zero"
  | "negative"
  | "overload"
  | "silent"
  | "disconnect-mid-read";

export interface SimulatorSettings {
  weightKg: number;
  unstableReads: number;
  mode: SimulatorMode;
}

export interface SimulatorPort extends ScalePortLike {
  /** Starts a new read: restarts the unstableReads / "2nd ENQ" counter. */
  resetRead(): void;
  /** Simulates a non-fatal serial error: the old stream errors, the port exposes a fresh readable. */
  injectError(): void;
}

function payloadFor(s: SimulatorSettings, n: number): string {
  switch (s.mode) {
    case "never-stable":
      return "IIIII";
    case "zero":
      return "00000";
    case "negative":
      return "NNNNN";
    case "overload":
      return "SSSSS";
    case "disconnect-mid-read":
    case "normal":
      return n < s.unstableReads
        ? "IIIII"
        : String(Math.round(s.weightKg * 1000)).padStart(5, "0");
    default:
      return "";
  }
}

/** Deterministic fake serial port. `settings` is read at every ENQ, so the caller may mutate it live. */
export function createSimulatorPort(settings: SimulatorSettings): SimulatorPort {
  class Port extends EventTarget {
    readable: ReadableStream<Uint8Array> | null = null;
    writable: WritableStream<Uint8Array> | null = null;
    #reads = 0;
    #ctl: ReadableStreamDefaultController<Uint8Array> | null = null;
    #dead = false;

    resetRead() {
      this.#reads = 0;
    }

    async open() {
      this.#dead = false;
      this.#newReadable();
      this.writable = new WritableStream<Uint8Array>({
        write: (chunk) => {
          for (const byte of chunk) if (byte === ENQ) this.#onEnq();
        },
      });
    }

    #newReadable() {
      this.readable = new ReadableStream<Uint8Array>({ start: (c) => void (this.#ctl = c) });
    }

    injectError() {
      this.#ctl?.error(new Error("simulated parity error"));
      this.#newReadable();
    }

    async close() {
      this.#dead = true;
      this.readable = null;
      this.writable = null;
    }

    #onEnq() {
      const ctl = this.#ctl;
      if (this.#dead || !ctl || settings.mode === "silent") return;
      const n = this.#reads++;
      if (settings.mode === "disconnect-mid-read" && n >= 1) {
        this.#dead = true;
        ctl.error(new Error("simulated disconnect"));
        this.readable = null; // a lost port has no readable, unlike a non-fatal error
        this.dispatchEvent(new Event("disconnect"));
        return;
      }
      const frame = encodeFrame(payloadFor(settings, n));
      ctl.enqueue(frame.slice(0, 4)); // 2 chunks to exercise reassembly
      ctl.enqueue(frame.slice(4));
    }
  }
  return new Port();
}
