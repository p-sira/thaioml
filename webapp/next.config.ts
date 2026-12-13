import { createMDX } from 'fumadocs-mdx/next';
import type { NextConfig } from "next";
import { getDeploymentId } from "@opennextjs/cloudflare";
import path from "path";

const withMDX = createMDX();

const nextConfig: NextConfig = {
  deploymentId: process.env.NEXT_DEPLOYMENT_ID || getDeploymentId(),
  outputFileTracingRoot: path.resolve(__dirname),
  skipTrailingSlashRedirect: true,
  async headers() {
    return [
      {
        source: '/:path*',
        has: [{ type: 'header', key: 'accept', value: '.*text/html.*' }],
        missing: [{ type: 'header', key: 'rsc' }],
        headers: [{ key: 'Speculation-Rules', value: '"/speculation-rules.json"' }],
      },
      {
        source: '/speculation-rules.json',
        headers: [{ key: 'Content-Type', value: 'application/speculationrules+json' }],
      },
    ];
  },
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
