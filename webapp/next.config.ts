import { createMDX } from 'fumadocs-mdx/next';
import type { NextConfig } from "next";
import { getDeploymentId } from "@opennextjs/cloudflare";
import path from "path";

const withMDX = createMDX();

const nextConfig: NextConfig = {
  deploymentId: process.env.NEXT_DEPLOYMENT_ID || getDeploymentId(),
  outputFileTracingRoot: path.resolve(__dirname),
  skipTrailingSlashRedirect: true,
  async redirects() {
    return [
      { source: '/cms', destination: '/studio', permanent: true },
      { source: '/editorial/:path*', destination: '/studio/:path*', permanent: true },
    ];
  },
  turbopack: {
    root: path.resolve(__dirname),
  },
};

export default withMDX(nextConfig);
