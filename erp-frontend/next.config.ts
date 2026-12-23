import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  reactCompiler: true,
  // Always defined, so the simulator gate folds to false (and the code drops) in a build without the flag.
  env: { NEXT_PUBLIC_SCALE_SIMULATOR: process.env.NEXT_PUBLIC_SCALE_SIMULATOR ?? '0' },
};

export default nextConfig;
