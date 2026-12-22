import { defineCloudflareConfig } from "@opennextjs/cloudflare";

const config = {
  buildCommand: "npm run build && node scripts/prepare-static-library.mjs",
  ...defineCloudflareConfig(),
  cloudflare: { skewProtection: { enabled: true } },
};

export default config;
