#!/usr/bin/env node
// Copies the on-device body tracker's runtime (@mediapipe/tasks-vision's wasm
// folder) into public/vendor/mediapipe/wasm, where the patient's camera panel
// loads it from (src/components/patient/session/camera/poseTracker.ts).
//
// Self-hosted so the browser never runs a script from a third-party CDN, and
// copied rather than committed because the two .wasm files are 14 MB each and
// already sit in node_modules at the exact version package.json pins. Runs
// before `dev` and `build` (predev / prebuild); public/vendor/ is gitignored.
//
// Idempotent: a file already there with the same size is left alone.

import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const to = join(root, "public", "vendor", "mediapipe", "wasm");

if (!existsSync(from)) {
  console.error(`copy-pose-wasm: ${from} is missing -- run npm install first.`);
  process.exit(1);
}
mkdirSync(to, { recursive: true });
let copied = 0;
for (const name of readdirSync(from)) {
  const src = join(from, name);
  const dest = join(to, name);
  if (!statSync(src).isFile()) continue;
  if (existsSync(dest) && statSync(dest).size === statSync(src).size) continue;
  copyFileSync(src, dest);
  copied += 1;
}
console.log(`copy-pose-wasm: ${copied} file(s) copied to public/vendor/mediapipe/wasm`);
