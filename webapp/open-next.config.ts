import { defineCloudflareConfig } from "@opennextjs/cloudflare";

const config = {
  buildCommand: "THAIOML_PACKAGE_SEARCH=1 npm run build && node scripts/prepare-static-library.mjs",
  ...defineCloudflareConfig(),
  cloudflare: { skewProtection: { enabled: true } },
};

export default config;
