#!/usr/bin/env node
// Make one of the new home page's step clips from a Pexels video.
//
//   node scripts/encode-home-clip.mjs --id 3209828 --file v6-exercise \
//     [--focus 0.5,0.4] [--start 2] [--length 12] [--fade 0.6] [--src local.mp4]
//     [--dir conditions] [--blur 4] [--zoom 1.2] [--aspect 4:5] [--mirror]
//
// Writes to public/videos/<dir>/ (home unless --dir says otherwise):
//   <file>-1080.mp4    1728x1080 H.264, wider screens
//   <file>-720.mp4     1152x720 H.264, phones and save-data
//   (1080 and 720 pixels tall at another --aspect: 4:5 is 864x1080 and 576x720)
//   <file>-poster.webp the clip's first frame
// and a contact sheet (four frames) to the work folder, to check the framing.
//
// Every output is cut to the slot's box (16:10 unless --aspect says otherwise) here, at --focus (x,y from 0 to
// 1, where the subject is), so the browser never crops it again and every
// screen shows the same frame. The end cross-fades into the start, so the
// loop has no jump. Muted: the audio track is dropped.
//
// --zoom crops tighter than the largest box (1.2 = a box 1/1.2 the
// size), which leaves room to move the subject with --focus when it sits
// too near an edge of the source.
//
// --mirror flips the clip left to right (after the crop, so --focus is
// read on the original frame): for a hero whose words would otherwise sit
// over a face.
//
// --blur bakes a soft Gaussian blur (its strength in pixels of the 1080
// file) into every output, for a clip that plays behind text: the browser
// then has no filter to run, and a blurred file is far smaller.
//
// Then add { file, pexelsId } to HOME_CLIPS in src/lib/homeClips.ts, or for
// --dir conditions to CONDITION_CLIPS in src/lib/conditionClips.ts.
// Needs ffmpeg/ffprobe and curl. Downloads only from pexels.com.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, statSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, all) => {
    if (cur.startsWith("--")) acc.push([cur.slice(2), all[i + 1]?.startsWith("--") ? "true" : all[i + 1]]);
    return acc;
  }, [])
);

function fail(msg) {
  console.error(`encode-home-clip: ${msg}`);
  process.exit(1);
}

const id = Number(args.id);
const file = args.file;
if (!Number.isInteger(id) || id <= 0) fail("--id <pexels video id> is required");
if (!file || !/^[a-z0-9-]+$/.test(file)) fail("--file must be lowercase letters, digits and dashes (e.g. v6-exercise)");
const [fx, fy] = (args.focus ?? "0.5,0.5").split(",").map(Number);
if (![fx, fy].every((n) => n >= 0 && n <= 1)) fail("--focus is x,y between 0 and 1");
const start = Number(args.start ?? 0);
const fade = Number(args.fade ?? 0.6);
const dir = args.dir ?? "home";
if (!/^[a-z0-9-]+$/.test(dir)) fail("--dir is one folder name under public/videos (e.g. conditions)");
const zoom = Number(args.zoom ?? 1);
if (!(zoom >= 1 && zoom <= 2)) fail("--zoom is from 1 (the whole frame) to 2");
const [aw, ah] = (args.aspect ?? "16:10").split(":").map(Number);
if (!(aw > 0 && ah > 0 && aw / ah >= 0.5 && aw / ah <= 2)) fail("--aspect is width:height, e.g. 4:5, between 1:2 and 2:1");
const ratio = aw / ah;
const blur = Number(args.blur ?? 0);
if (!(blur >= 0 && blur <= 20)) fail("--blur is a strength from 0 to 20");
const mirror = "mirror" in args && args.mirror !== "false";

const OUT = resolve("public/videos", dir);
mkdirSync(OUT, { recursive: true });
const work = args.work ? resolve(args.work) : mkdtempSync(join(tmpdir(), `clip-${id}-`));
mkdirSync(work, { recursive: true });

const run = (cmd, argv) => execFileSync(cmd, argv, { stdio: ["ignore", "pipe", "inherit"] }).toString();

// 1. The source: a local file, or Pexels' own download link (it redirects
//    to the largest file on videos.pexels.com).
let src = args.src ? resolve(args.src) : join(work, `pexels-${id}.mp4`);
if (!args.src && !existsSync(src)) {
  console.log(`downloading pexels video ${id}...`);
  run("curl", ["-fsSL", "--max-redirs", "3", "--proto", "=https", "-A", "Mozilla/5.0", "-o", src, `https://www.pexels.com/download/video/${id}/`]);
}

// 2. Its size and length.
const probe = JSON.parse(
  run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration", "-of", "json", src])
);
const w = probe.streams[0].width;
const h = probe.streams[0].height;
const duration = Number(probe.format.duration);
const even = (n) => Math.floor(n / 2) * 2;
const big = { w: even(1080 * ratio), h: 1080 };
const small = { w: even(720 * ratio), h: 720 };
if (w < big.w || h < big.h) console.warn(`warning: source is ${w}x${h}, smaller than ${big.w}x${big.h} -- the 1080 file will be upscaled`);
const length = Math.min(Number(args.length ?? 12), duration - start);
if (!(length > fade * 3)) fail(`clip too short: ${length.toFixed(1)}s from --start ${start}`);

// 3. The slot's crop around the focus point.
let cw = w;
let ch = h;
if (w / h > ratio) cw = even(h * ratio);
else ch = even(w / ratio);
cw = even(cw / zoom);
ch = even(ch / zoom);
const cx = even((w - cw) * fx);
const cy = even((h - ch) * fy);
const crop = `crop=${cw}:${ch}:${cx}:${cy}`;
console.log(`source ${w}x${h}, ${duration.toFixed(1)}s -> crop ${cw}x${ch} at ${cx},${cy}, ${start}s +${length.toFixed(1)}s`);

// 4. A near-lossless master, 1080 pixels tall: the tail cross-fades into the
//    clip's opening, so the last frame leads straight back into the first.
const master = join(work, `${file}-master.mp4`);
const L = length;
const F = fade;
run("ffmpeg", [
  "-y", "-v", "error", "-ss", String(start), "-t", String(L), "-i", src,
  "-filter_complex",
  `[0:v]${crop}${mirror ? ",hflip" : ""},scale=${big.w}:${big.h}:flags=lanczos${blur > 0 ? `,gblur=sigma=${blur}` : ""},fps=30,format=yuv420p,setsar=1,split=2[a][b];` +
    `[a]trim=start=${F},setpts=PTS-STARTPTS[A];[b]trim=end=${F},setpts=PTS-STARTPTS[B];` +
    `[A][B]xfade=transition=fade:duration=${F}:offset=${(L - 2 * F).toFixed(3)}[v]`,
  "-map", "[v]", "-an", "-c:v", "libx264", "-preset", "slow", "-crf", "12", master,
]);

// 5. The two files the page serves, and the poster.
const h264 = ["-an", "-c:v", "libx264", "-preset", "slow", "-profile:v", "high", "-pix_fmt", "yuv420p", "-g", "60", "-movflags", "+faststart"];
run("ffmpeg", ["-y", "-v", "error", "-i", master, ...h264, "-crf", "25", join(OUT, `${file}-1080.mp4`)]);
run("ffmpeg", ["-y", "-v", "error", "-i", master, "-vf", `scale=${small.w}:${small.h}:flags=lanczos`, ...h264, "-crf", "27", join(OUT, `${file}-720.mp4`)]);
run("ffmpeg", ["-y", "-v", "error", "-i", master, "-frames:v", "1", "-vf", `scale=${small.w}:${small.h}:flags=lanczos`, "-c:v", "libwebp", "-quality", "80", join(OUT, `${file}-poster.webp`)]);

// 6. A contact sheet of four frames, to check the subject stays in frame.
const sheet = join(work, `${file}-sheet.jpg`);
const step = (L - F) / 4;
run("ffmpeg", [
  "-y", "-v", "error", "-i", master,
  "-vf", `fps=1/${step.toFixed(3)},scale=${even(360 * ratio)}:360,tile=2x2:padding=6:color=white`, "-frames:v", "1", sheet,
]);

const kb = (p) => `${Math.round(statSync(p).size / 1024)} KB`;
for (const suffix of ["-1080.mp4", "-720.mp4", "-poster.webp"]) {
  const p = join(OUT, `${file}${suffix}`);
  console.log(`${p}  ${kb(p)}`);
}
console.log(`contact sheet: ${sheet}`);
console.log(`\nAdd to ${dir === "conditions" ? "CONDITION_CLIPS in src/lib/conditionClips.ts" : "HOME_CLIPS in src/lib/homeClips.ts"}:\n  { file: "${file}", pexelsId: ${id} }`);
