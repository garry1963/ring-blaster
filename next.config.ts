import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone",
  allowedDevOrigins: ["**.run.app", "**.googleusercontent.com", "127.0.0.1"],
};

export default nextConfig;
