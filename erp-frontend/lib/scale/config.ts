import { z } from "zod";

export const SIMULATOR_MODES = [
  "normal", "never-stable", "zero", "negative", "overload", "silent", "disconnect-mid-read",
] as const;

export const scaleConfigSchema = z.object({
  protocol: z.enum(["off", "toledo-filizola", "simulator"]),
  baudRate: z.union([z.literal(2400), z.literal(4800), z.literal(9600)]),
  dataBits: z.union([z.literal(7), z.literal(8)]),
  parity: z.enum(["none", "even", "odd"]),
  stopBits: z.union([z.literal(1), z.literal(2)]),
  decimals: z.union([z.literal(2), z.literal(3)]),
  autoRead: z.boolean(),
  simulator: z.object({
    weightKg: z.number().positive().max(99.999),
    unstableReads: z.number().int().min(0).max(20),
    mode: z.enum(SIMULATOR_MODES),
  }),
  port: z.object({ usbVendorId: z.number(), usbProductId: z.number() }).optional(),
});

export type ScaleConfig = z.infer<typeof scaleConfigSchema>;

export const DEFAULT_SCALE_CONFIG: ScaleConfig = {
  protocol: "off",
  baudRate: 2400,
  dataBits: 8,
  parity: "none",
  stopBits: 1,
  decimals: 3,
  autoRead: true,
  simulator: { weightKg: 0.512, unstableReads: 3, mode: "normal" },
};

// Both operands are inlined at build time (output: 'export'). UI/hook code repeats this test literally at each
// use (an imported const is not folded, so "Simulador" would stay in prod bundles); keep them in sync.
export const SIMULATOR_ENABLED =
  process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_SCALE_SIMULATOR === "1";

export function isSerialSupported(): boolean {
  return typeof navigator !== "undefined" && "serial" in navigator && window.isSecureContext;
}

/** Untrusted localStorage value -> valid config; invalid -> defaults; disabled simulator -> off. */
export function parseScaleConfig(raw: unknown): ScaleConfig {
  const r = scaleConfigSchema.safeParse(raw);
  if (!r.success) return DEFAULT_SCALE_CONFIG;
  return r.data.protocol === "simulator" && !SIMULATOR_ENABLED ? { ...r.data, protocol: "off" } : r.data;
}
