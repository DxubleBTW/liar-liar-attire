import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

// No page is ever rebuilt after a deployment, so the ones made by the build are served as they are.
export default defineCloudflareConfig({ incrementalCache: staticAssetsIncrementalCache });
