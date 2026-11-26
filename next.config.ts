import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Separate output for the e2e build so it never clobbers a running `pnpm dev`.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  // Keep the Next.js dev badge out of screen recordings.
  devIndicators: false,
};

export default nextConfig;
