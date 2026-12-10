import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // A static site: the browser talks to the node and the indexer itself, keys never leave it.
  output: "export",
  transpilePackages: ["@zkorp/spq-client", "@zkorp/spq-wallet-core"],
};

export default nextConfig;
