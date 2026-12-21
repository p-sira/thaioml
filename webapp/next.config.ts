import { createMDX } from 'fumadocs-mdx/next';
import type { NextConfig } from "next";
import { getDeploymentId } from "@opennextjs/cloudflare";
import { existsSync } from "node:fs";
import path from "path";
import { buildLibraryRedirects } from './src/lib/build-library-redirects';
import { redirectDestination } from './src/lib/library-redirects';

const withMDX = createMDX();

const deploymentId = process.env.NEXT_DEPLOYMENT_ID || getDeploymentId();
const nextConfig: NextConfig = {
  deploymentId,
  // Next consumes and removes data-dpl-id before client components hydrate.
  env: { NEXT_PUBLIC_STUDIO_BUILD: process.env.NODE_ENV === 'production' ? deploymentId : '' },
  outputFileTracingRoot: path.resolve(__dirname),
  skipTrailingSlashRedirect: true,
  // Preserve Next 16's HTML-limited crawler defaults and include LINE previews,
  // which need asynchronous profile metadata in the initial document head.
  htmlLimitedBots: /[\w-]+-Google|Google-[\w-]+|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti|googleweblight|\bLine(?:\/|Bot)/i,
  async headers() {
    return [
      {
        source: '/studio/certificates/:path*',
        headers: [
          { key: 'Cache-Control', value: 'private, no-store' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
        ],
      },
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
      { source: '/studio/editorial/:slug([A-Za-z0-9][A-Za-z0-9_-]*).md', destination: '/studio/editorial/:slug', permanent: true },
      { source: '/editorial/:path*', destination: '/studio/:path*', permanent: true },
      { source: '/:slug([A-Za-z0-9][A-Za-z0-9_-]*).md', destination: '/:slug', permanent: true },
      { source: '/:section(guidelines|articles|stub)/:path+.md', destination: '/:section/:path+', permanent: true },
      ...buildLibraryRedirects().articles.flatMap(({ from, to }) => {
        const { target, fragment } = redirectDestination(to);
        return existsSync(path.join(__dirname, 'content/docs/articles', `${target}.md`))
          ? [{ source: `/articles/${from}`, destination: `/articles/${target}${fragment}`, permanent: true }]
          : [];
      }),
    ];
  },
  turbopack: {
    root: path.resolve(__dirname),
  },
};

export default withMDX(nextConfig);
