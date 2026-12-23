import assert from "node:assert/strict";
import { test } from "node:test";
import { parseScaleConfig, DEFAULT_SCALE_CONFIG } from "./config.ts";
import { encodeFrame, parseLastFrame } from "./protocol.ts";
import type { Frame } from "./protocol.ts";
import { createScaleReader, readStableWeight } from "./reader.ts";
import { createSimulatorPort } from "./simulator.ts";
import type { SimulatorMode } from "./simulator.ts";

const bytes = (...b: (number | string)[]) =>
  Uint8Array.from(b.flatMap((x) => (typeof x === "number" ? [x] : [...x].map((c) => c.charCodeAt(0)))));
const STX = 2, ETX = 3, CR = 13;
const parse = (b: Uint8Array, d: 2 | 3 = 3) => parseLastFrame(b, d).frame;

test("parser: chunk reassembly (AC15)", () => {
  const a = parseLastFrame(bytes(STX, "005"), 3);
  assert.equal(a.frame, null);
  const b = parseLastFrame(Uint8Array.from([...a.rest, ...bytes("12", ETX)]), 3);
  assert.deepEqual(b.frame, { status: "stable", kg: 0.512 });
  assert.equal(b.rest.length, 0);
});

test("parser: last of concatenated frames wins; trailing partial kept", () => {
  assert.deepEqual(parse(bytes(STX, "00100", ETX, STX, "00512", ETX)), { status: "stable", kg: 0.512 });
  const r = parseLastFrame(bytes(STX, "00100", ETX, STX, "00"), 3);
  assert.deepEqual(r.frame, { status: "stable", kg: 0.1 });
  assert.deepEqual([...r.rest], [STX, 48, 48]);
});

test("parser: statuses, CR, kg suffix, decimal point, decimals 2, garbage", () => {
  assert.deepEqual(parse(bytes(STX, "IIIII", ETX)), { status: "unstable" });
  assert.deepEqual(parse(bytes(STX, "NNNNN", ETX)), { status: "negative" });
  assert.deepEqual(parse(bytes(STX, "SSSSS", ETX)), { status: "overload" });
  assert.deepEqual(parse(bytes(STX, "00512", CR)), { status: "stable", kg: 0.512 });
  assert.deepEqual(parse(bytes(STX, "00512kg", ETX)), { status: "stable", kg: 0.512 });
  assert.deepEqual(parse(bytes(STX, "1.250", ETX)), { status: "stable", kg: 1.25 });
  assert.deepEqual(parse(bytes(STX, "1,250", ETX)), { status: "stable", kg: 1.25 });
  assert.deepEqual(parse(bytes(STX, "01250", ETX), 2), { status: "stable", kg: 12.5 });
  assert.deepEqual(parse(bytes(STX, "00000", ETX)), { status: "zero" });
  assert.deepEqual(parse(bytes(STX, "ab?!", ETX)), { status: "invalid" });
  assert.deepEqual(parse(bytes(STX, ETX)), { status: "invalid" });
  assert.equal(parse(bytes("noise")), null);
});

test("encodeFrame is STX payload ETX", () => {
  assert.deepEqual([...encodeFrame("00512")], [STX, 48, 48, 53, 49, 50, ETX]);
});

async function run(mode: SimulatorMode, over: { weightKg?: number; unstableReads?: number } = {}, signal?: AbortSignal) {
  const port = createSimulatorPort({ weightKg: 0.512, unstableReads: 3, mode, ...over });
  await port.open({ baudRate: 2400 });
  const reader = createScaleReader(port, 3);
  const seen: Frame[] = [];
  const result = await readStableWeight(reader, { intervalMs: 10, timeoutMs: 200, signal, onFrame: (f) => seen.push(f) });
  await reader.close();
  return { result, seen };
}

test("normal: 3 unstable then stable 0.512, 2-chunk delivery (AC6)", async () => {
  const { result, seen } = await run("normal");
  assert.deepEqual(result, { status: "stable", kg: 0.512 });
  assert.deepEqual(seen.map((f) => f.status), ["unstable", "unstable", "unstable", "stable"]);
});

test("never-stable -> timeout (AC9)", async () => {
  const { result } = await run("never-stable");
  assert.deepEqual(result, { status: "timeout", last: { status: "unstable" } });
});

test("zero -> timeout, last zero, never stable (AC10)", async () => {
  const { result } = await run("zero");
  assert.deepEqual(result, { status: "timeout", last: { status: "zero" } });
});

test("negative / overload -> timeout with that status (AC11)", async () => {
  assert.deepEqual((await run("negative")).result, { status: "timeout", last: { status: "negative" } });
  assert.deepEqual((await run("overload")).result, { status: "timeout", last: { status: "overload" } });
});

test("silent -> timeout, last null (AC14)", async () => {
  assert.deepEqual((await run("silent")).result, { status: "timeout", last: null });
});

test("disconnect-mid-read -> disconnected, close resolves (AC12)", async () => {
  assert.deepEqual((await run("disconnect-mid-read")).result, { status: "disconnected" });
});

test("abort -> aborted", async () => {
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 30);
  const port = createSimulatorPort({ weightKg: 0.5, unstableReads: 3, mode: "never-stable" });
  await port.open({ baudRate: 2400 });
  const reader = createScaleReader(port, 3);
  const r = await readStableWeight(reader, { intervalMs: 10, timeoutMs: 5000, signal: ac.signal });
  await reader.close();
  assert.deepEqual(r, { status: "aborted" });
});

test("resetRead restarts unstableReads", async () => {
  const port = createSimulatorPort({ weightKg: 1.25, unstableReads: 2, mode: "normal" });
  await port.open({ baudRate: 2400 });
  const reader = createScaleReader(port, 3);
  const first = await readStableWeight(reader, { intervalMs: 10, timeoutMs: 200 });
  port.resetRead();
  const seen: string[] = [];
  await readStableWeight(reader, { intervalMs: 10, timeoutMs: 200, onFrame: (f) => seen.push(f.status) });
  await reader.close();
  assert.deepEqual(first, { status: "stable", kg: 1.25 });
  assert.deepEqual(seen, ["unstable", "unstable", "stable"]);
});

test("config: invalid -> defaults; valid kept", () => {
  assert.deepEqual(parseScaleConfig({ protocol: "x" }), DEFAULT_SCALE_CONFIG);
  assert.deepEqual(parseScaleConfig(null), DEFAULT_SCALE_CONFIG);
  const ok = { ...DEFAULT_SCALE_CONFIG, protocol: "toledo-filizola" as const, baudRate: 9600 as const };
  assert.deepEqual(parseScaleConfig(ok), ok);
});
