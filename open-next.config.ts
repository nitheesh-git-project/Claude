// OpenNext adapter settings for Cloudflare Workers (docs/CLOUDFLARE.md).
//
// The public pages re-render every five minutes (`revalidate = 300`) and the
// admin clears cached pages after an edit (revalidatePath / revalidateTag), so
// the cache has to be writable and shared by every copy of the Worker:
//   - R2 holds the rendered pages (incremental cache),
//   - D1 records which tags/paths were cleared and when (tag cache),
//   - the in-memory queue de-duplicates background re-renders, which is
//     enough at this site's traffic (swap for the Durable Object queue if it
//     ever is not).
import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import d1NextTagCache from "@opennextjs/cloudflare/overrides/tag-cache/d1-next-tag-cache";
import memoryQueue from "@opennextjs/cloudflare/overrides/queue/memory-queue";

export default defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
  tagCache: d1NextTagCache,
  queue: memoryQueue,
});
