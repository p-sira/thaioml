import { defineCloudflareConfig } from "@opennextjs/cloudflare";

const config = {
  ...defineCloudflareConfig(),
  cloudflare: { skewProtection: { enabled: true } },
};

export default config;
