import { ValueTransformer } from 'typeorm';

/** Postgres numeric comes back as string; expose it as a JS number. */
export const numeric: ValueTransformer = {
  to: (v: number | null | undefined) => v,
  from: (v: string | null) => (v === null || v === undefined ? v : Number(v)),
};
