#!/usr/bin/env node
// Runs one quality-gate runner end to end on the provisioned local stack and
// writes its verdict.
//
//   node scripts/ci/run-runner.mjs <runner> [--shard i/n]
//
// <runner> is one of lib/manifest.mjs's RUNNERS. With --shard, only shard i
// of n runs (lib/shards.mjs decides which files, from
// scripts/ci/runner-shards.json): whole files spread by measured duration,
// plus a 1/n slice -- Playwright's own --shard -- of each file the config
// splits. Without it the whole runner runs, every shard's files in turn,
// which is what reproducing a runner locally wants. Artifacts go to
// e2e-artifacts/<label>/, the label being `admin-2of8` or, unsplit, `admin`.
//
// 1. Preflight (scripts/ci/preflight.mjs). An unsafe target stops here and
//    nothing else runs. A blocked one (no Razorpay test keys) still runs the
//    specs for evidence, but the runner can only end `blocked`, never passed.
// 2. Selects the runner's specs from e2e/coverage-manifest.json. Zero is a
//    failure: a runner with nothing to run must not report green.
// 3. Starts the fake Razorpay (e2e/fake-razorpay.mjs) on loopback and points
//    the app and Playwright at it through RAZORPAY_API_BASE_URL, whatever
//    Razorpay keys the job holds: the gate never calls the real gateway, and
//    the egress guard refuses api.razorpay.com once the fake is configured.
//    The webhook specs sign with RAZORPAY_WEBHOOK_SECRET, which the workflow
//    generates per run.
// 4. Starts one `next dev` for the whole runner (the browser specs must run
//    against dev, not start -- see docs/rules/testing.md) with the egress
//    guard preloaded, so any server-side call to a host that is not
//    loopback or a font host is refused and logged (the real Razorpay API too,
//    once the fake is set), then requests the main pages once, in parallel, so their first compile
//    is not charged to the first spec that opens them (never fatal).
// 5. Integrity scripts that build their own fixtures, then the specs per
//    Playwright project (destructive ones in a separate, final invocation),
//    then the SQL checks that read rows the specs leave behind.
// 6. Writes e2e-artifacts/<label>/summary.json and summary.md (sanitised),
//    appends the summary to $GITHUB_STEP_SUMMARY, and exits 0 only on
//    `passed`. The verdict rules are in lib/runner.mjs and are unit-tested.
//
// It never reads .env.local. Everything comes from the environment that
// scripts/ci/provision-local-stack.sh exported.

import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import { appendFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RUNNERS } from "./lib/manifest.mjs";
import { planRunner, renderSummaryMarkdown, summarize } from "./lib/runner.mjs";
import { parseShardArg, shardLabel } from "./lib/shards.mjs";
import { parseOnly } from "./lib/quickGate.mjs";
import { sanitize, sanitizeDeep, truncate } from "./lib/sanitize.mjs";
import { runPreflight, reportPreflight } from "./preflight.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const runner = process.argv[2];
const shardAt = process.argv.indexOf("--shard");
const shard = shardAt > 0 ? parseShardArg(process.argv[shardAt + 1]) : { index: 1, total: 1 };
if (!RUNNERS.includes(runner) || !shard) {
  console.error(`usage: run-runner.mjs <${RUNNERS.join("|")}> [--shard i/n]`);
  process.exit(2);
}
const shardConfig = JSON.parse(readFileSync(path.join(root, "scripts", "ci", "runner-shards.json"), "utf8"));
const label = shardLabel(runner, shard.index, shard.total);

const artifacts = path.join(root, "e2e-artifacts", label);
mkdirSync(artifacts, { recursive: true });
const egressLog = path.join(artifacts, "egress-denied.log");
const guard = path.join(root, "scripts", "ci", "egress-guard.mjs");
const baseUrl = process.env.E2E_BASE_URL ?? "http://localhost:3000";

// The fake gateway always takes precedence in the gate, so it is set on this
// process too: the preflight then checks it (loopback only) and the egress
// guard refuses the real Razorpay API for everything started from here.
const fakeGatewayPort = Number(process.env.FAKE_RAZORPAY_PORT) || 4010;
process.env.RAZORPAY_API_BASE_URL = `http://127.0.0.1:${fakeGatewayPort}`;

const childEnv = {
  ...process.env,
  ARTIFACT_DIR: artifacts,
  E2E_GATE: "1",
  E2E_BASE_URL: baseUrl,
  // admin-login.spec.ts types into the real form. In the gate the browser
  // reaches the local stack directly, so the same dev server serves it.
  E2E_LOGIN_BASE_URL: process.env.E2E_LOGIN_BASE_URL ?? baseUrl,
  NEXT_TELEMETRY_DISABLED: "1",
  NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${guard}`.trim(),
};

function identity() {
  const git = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
  const supa = spawnSync("supabase", ["--version"], { encoding: "utf8" });
  return {
    // On a pull_request run GITHUB_SHA is the temporary merge commit, which
    // nobody can check out later; the workflow passes the PR's own head.
    commit: process.env.GATE_HEAD_SHA || process.env.GITHUB_SHA || git.stdout?.trim() || "unknown",
    ref: process.env.GITHUB_HEAD_REF || process.env.GITHUB_REF_NAME || "",
    runId: process.env.GITHUB_RUN_ID ?? "local",
    attempt: process.env.GITHUB_RUN_ATTEMPT ?? "",
    machine: process.env.RUNNER_NAME ?? "local",
    stack: `local Supabase ${supa.stdout?.trim() || "?"} · node ${process.version}`,
  };
}

function writeLog(name, text) {
  const file = path.join(artifacts, "logs", name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, sanitize(text ?? ""));
}

function runScript(script) {
  console.log(`::group::${script}`);
  const isSql = script.endsWith(".sql");
  const result = isSql
    ? spawnSync("psql", [process.env.DATABASE_URL, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-f", script], {
        cwd: root,
        env: childEnv,
        encoding: "utf8",
        timeout: 10 * 60_000,
      })
    : spawnSync("node", [script], { cwd: root, env: childEnv, encoding: "utf8", timeout: 15 * 60_000 });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  writeLog(`${path.basename(script)}.log`, output);
  console.log(sanitize(truncate(output, 6000)));
  console.log("::endgroup::");
  return { script, exitCode: result.status ?? (result.error ? -1 : null) };
}

// Playwright's own output is not printed raw: on a failure the list reporter
// echoes the request's headers, cookie included, so every line goes through
// the sanitiser on its way to the job log and to logs/playwright-*.log.
// Lines are scrubbed whole; a secret split across two chunks would slip past
// a per-chunk scrub.
function runPlaywright(project, phase, files, playwrightShard) {
  const dir = path.join(artifacts, `${project}-${phase}`);
  const sliced = playwrightShard ? ` (tests ${playwrightShard} of the file)` : "";
  console.log(`::group::Playwright ${project} (${phase}): ${files.length} spec(s)${sliced}`);
  mkdirSync(path.join(artifacts, "logs"), { recursive: true });
  const logFile = path.join(artifacts, "logs", `playwright-${project}-${phase}.log`);
  writeFileSync(logFile, "");
  return new Promise((resolve) => {
    // A split file is one runner-shards.json declares independent and
    // read-only (test.describe.configure({ mode: "parallel" })), so its slice
    // also runs on several workers: layout-audit alone was a fifth of the
    // suite, one page at a time across 17 viewports.
    const workers = playwrightShard ? [`--workers=${Number(process.env.GATE_SPLIT_WORKERS) > 0 ? Number(process.env.GATE_SPLIT_WORKERS) : 3}`] : [];
    const args = ["playwright", "test", `--project=${project}`, ...(playwrightShard ? [`--shard=${playwrightShard}`] : []), ...workers];
    const child = spawn("npx", [...args, ...files.map((f) => `e2e/${f}`)], {
      cwd: root,
      env: { ...childEnv, E2E_ARTIFACT_DIR: dir },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const pending = { stdout: "", stderr: "" };
    const emit = (line) => {
      const clean = sanitize(line);
      console.log(clean);
      appendFileSync(logFile, `${clean}\n`);
    };
    for (const stream of ["stdout", "stderr"]) {
      child[stream].setEncoding("utf8");
      child[stream].on("data", (chunk) => {
        const lines = (pending[stream] + chunk).split("\n");
        pending[stream] = lines.pop();
        for (const line of lines) emit(line);
      });
    }
    const timer = setTimeout(() => child.kill("SIGKILL"), 90 * 60_000);
    child.on("close", (code) => {
      clearTimeout(timer);
      for (const stream of ["stdout", "stderr"]) if (pending[stream]) emit(pending[stream]);
      console.log("::endgroup::");
      // The JSON and JUnit reports carry the same call logs, headers
      // included, and are uploaded as "sanitised", so they are rewritten
      // here. The JSON one is scrubbed value by value: a text-level scrub
      // could eat an escaped quote and leave a file the verdict cannot read.
      // The HTML report embeds them in a zip and cannot be scrubbed; the
      // workflow uploads it only with the traces.
      const junitFile = path.join(dir, "junit.xml");
      if (existsSync(junitFile)) writeFileSync(junitFile, sanitize(readFileSync(junitFile, "utf8")));
      const reportFile = path.join(dir, "report.json");
      let report = null;
      if (existsSync(reportFile)) {
        try {
          report = sanitizeDeep(JSON.parse(readFileSync(reportFile, "utf8")));
          writeFileSync(reportFile, JSON.stringify(report));
        } catch {
          report = null;
        }
      }
      resolve({ project, phase, exitCode: code, report });
    });
  });
}

// The dev server's output goes straight to disk as it is written, so a crash
// or an out-of-memory restart halfway through a runner leaves its evidence
// behind; stopDevServer() sanitises the file in place at the end.
const devLogFile = path.join(artifacts, "logs", "next-dev.log");

async function startDevServer() {
  if (!(await portFree())) {
    console.error(`::error title=Port busy::something still answers on ${baseUrl}; not starting a second dev server over it`);
    return { child: null, log: { file: devLogFile } };
  }
  mkdirSync(path.dirname(devLogFile), { recursive: true });
  const out = openSync(devLogFile, "a");
  const log = { file: devLogFile };
  const child = spawn("npx", ["next", "dev", "-p", new URL(baseUrl).port || "3000"], {
    cwd: root,
    env: childEnv,
    stdio: ["ignore", out, out],
    detached: true,
  });
  child.on("exit", (code, signal) => {
    child.exitInfo = { code, signal, at: new Date().toISOString() };
  });
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) break;
    if ((await probe()).ok && child.exitCode === null && !child.exitInfo) return { child, log };
    await new Promise((r) => setTimeout(r, 1000));
  }
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    // already gone
  }
  scrubDevLog();
  return { child: null, log };
}

function scrubDevLog() {
  if (existsSync(devLogFile)) writeFileSync(devLogFile, sanitize(readFileSync(devLogFile, "utf8")));
}

// SIGTERM to the whole process group (npx, next dev and its next-server
// worker), then wait until the group is gone AND the port has stopped
// answering, escalating to SIGKILL. A new server started while the old one
// is still shutting down either loses the port to it -- and the old one
// answers the readiness check -- or shares .next/dev with it, and on the
// first GitHub run that is what turned existing routes into 404s.
async function stopDevServer(server) {
  if (!server?.child) return;
  const pgid = server.child.pid;
  const alive = () => {
    try {
      process.kill(-pgid, 0);
      return true;
    } catch {
      return false;
    }
  };
  const signal = (sig) => {
    try {
      process.kill(-pgid, sig);
    } catch {
      // already gone
    }
  };
  signal("SIGTERM");
  const deadline = Date.now() + 20_000;
  while (alive() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 250));
  if (alive()) {
    console.log("::notice title=Dev server stop::still running 20s after SIGTERM; sending SIGKILL");
    signal("SIGKILL");
    const killDeadline = Date.now() + 10_000;
    while (alive() && Date.now() < killDeadline) await new Promise((r) => setTimeout(r, 250));
  }
  await portFree();
  scrubDevLog();
}

// On a red runner, keep what the local stack's own services said. A spec that
// waits on Realtime (the admin Refresh badge) can only report "nothing
// arrived"; whether the change stream never started, stopped, or refused the
// subscription is in the Realtime and Postgres logs and nowhere else. Last
// 4000 lines each, through the same scrub as every other uploaded log.
function keepStackLogs() {
  const names = spawnSync("docker", ["ps", "--format", "{{.Names}}"], { encoding: "utf8" });
  if (names.status !== 0) return;
  for (const service of ["realtime", "db"]) {
    const container = names.stdout.split("\n").find((n) => n.startsWith(`supabase_${service}_`));
    if (!container) continue;
    const out = spawnSync("docker", ["logs", "--timestamps", "--tail", "4000", container], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    writeLog(`stack-${service}.log`, `${out.stdout ?? ""}${out.stderr ?? ""}`);
  }
}

function finish(summary) {
  const clean = sanitizeDeep(summary);
  writeFileSync(path.join(artifacts, "summary.json"), `${JSON.stringify(clean, null, 2)}\n`);
  const markdown = renderSummaryMarkdown(clean);
  writeFileSync(path.join(artifacts, "summary.md"), markdown);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
  console.log(markdown);
  if (!clean.passed) console.log(`::error title=Runner ${label} ${clean.status}::see the job summary and the failure-bundle-${label} artifact`);
  process.exit(clean.passed ? 0 : 1);
}

// Provisioning wrote its logs raw (it runs before any of this exists);
// sanitise them in place so every uploaded log has been through the scrub.
const provisionDir = path.join(artifacts, "provision");
if (existsSync(provisionDir)) {
  for (const name of readdirSync(provisionDir)) {
    const file = path.join(provisionDir, name);
    if (name.endsWith(".log")) writeFileSync(file, sanitize(readFileSync(file, "utf8")));
  }
}

const manifest = JSON.parse(readFileSync(path.join(root, "e2e", "coverage-manifest.json"), "utf8"));
// The quick tier passes the runner's selected files (the matrix's `only`,
// lib/quickGate.mjs); without it the runner runs everything it owns.
const only = parseOnly(process.env.GATE_ONLY_SPECS);
const plan = planRunner(manifest, runner, { ...shard, config: shardConfig, only });
if (only) console.log(`quick tier: ${plan.specs.length} of this runner's ${only.size} selected spec file(s) in this shard`);
const id = identity();

const preflight = runPreflight(process.env);
reportPreflight(preflight);
if (preflight.unsafe) {
  finish(summarize({ runner, manifest, preflight, plan, identity: id }));
}
if (plan.total === 0) {
  finish(summarize({ runner, manifest, preflight, plan, identity: id }));
}

// The fake Razorpay, for the whole runner (all its state is per order id, so
// spec files never need it restarted). Its log is evidence like the dev
// server's. If it does not come up, nothing falls back to Razorpay: the app's
// calls go to a closed loopback port and the money specs fail loudly.
const fakeGatewayLog = path.join(artifacts, "logs", "fake-razorpay.log");
let fakeGateway = null;
async function startFakeGateway() {
  mkdirSync(path.dirname(fakeGatewayLog), { recursive: true });
  const out = openSync(fakeGatewayLog, "a");
  const child = spawn("node", [path.join(root, "e2e", "fake-razorpay.mjs"), "--port", String(fakeGatewayPort)], {
    cwd: root,
    env: childEnv,
    stdio: ["ignore", out, out],
  });
  process.on("exit", () => {
    try {
      child.kill("SIGTERM");
    } catch {
      // already gone
    }
  });
  const health = () =>
    new Promise((resolve) => {
      const req = http.get(`${process.env.RAZORPAY_API_BASE_URL}/__fake/health`, { agent: false, timeout: 2000 }, (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      });
      req.on("timeout", () => req.destroy(new Error("timed out")));
      req.on("error", () => resolve(false));
    });
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) break;
    if (await health()) {
      console.log(`fake Razorpay up at ${process.env.RAZORPAY_API_BASE_URL}`);
      return child;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  console.error(`::error title=Fake gateway did not start::see logs/fake-razorpay.log; the money specs will fail`);
  return child;
}
fakeGateway = await startFakeGateway();

const server = await startDevServer();
const playwright = [];
const scripts = [];
if (!server.child) {
  console.error("::error title=App did not start::next dev did not answer within 180s; see logs/next-dev.log");
  finish(
    summarize({
      runner,
      manifest,
      preflight,
      plan,
      identity: id,
      playwright: plan.projects.map((p) => ({ project: p.project, phase: "app-start", exitCode: null, report: null })),
    })
  );
}

// Warm-up: `next dev` compiles a route on its first request, and on a fresh
// machine that first request is some spec's first step, inside its timeout.
// Asking for the main pages once, all at once, moves that compile here. A page
// a spec visits that is missing from this list is compiled in the middle of
// the test, which can reload the page under it: add new public pages here.
// Anonymous requests are enough to compile the public pages, the login pages
// and the proxy the dashboards sit behind. Nothing here can fail the runner:
// every error is logged and ignored, and the whole thing stops waiting after
// GATE_WARMUP_SECONDS (default 90).
const WARMUP_PATHS = [
  "/",
  "/get-started",
  "/book",
  "/book-home-visit",
  "/conditions",
  "/home-visit",
  "/how-it-works",
  "/faq",
  // The legal pages and the complaint form's API route: a route compiled for
  // the first time while a test is typing makes `next dev` rebuild and reload
  // the page under it (DR-004 lost its name, email and category that way: the
  // trace shows "[Fast Refresh] rebuilding" and a second "HMR connected"
  // between the fills, and the POST went out with them empty).
  "/privacy",
  "/terms",
  "/refunds",
  "/cookies",
  "/medical-disclaimer",
  "/grievances",
  "/api/grievances",
  "/patient/login",
  "/therapist/login",
  "/hospital/login",
  "/admin/login",
  "/dashboard",
  "/patient/dashboard",
  "/therapist/dashboard",
  "/hospital/dashboard",
  "/admin/dashboard",
];

function warmOne(pathname, timeoutMs) {
  const started = Date.now();
  return new Promise((resolve) => {
    const req = http.get(new URL(pathname, baseUrl), { agent: false, timeout: timeoutMs }, (res) => {
      res.resume();
      res.on("end", () => resolve(`${pathname} ${res.statusCode} ${Date.now() - started}ms`));
      res.on("error", () => resolve(`${pathname} ${res.statusCode} (body cut) ${Date.now() - started}ms`));
    });
    req.on("timeout", () => req.destroy(new Error("timed out")));
    req.on("error", (error) => resolve(`${pathname} not warmed (${error?.code ?? error?.message ?? error})`));
  });
}

async function warmUp() {
  const seconds = Number(process.env.GATE_WARMUP_SECONDS) >= 0 ? Number(process.env.GATE_WARMUP_SECONDS) : 90;
  if (seconds === 0) return;
  const started = Date.now();
  console.log(`::group::Warm-up: ${WARMUP_PATHS.length} pages, at most ${seconds}s`);
  try {
    const all = Promise.all(WARMUP_PATHS.map((p) => warmOne(p, seconds * 1000)));
    const cap = new Promise((resolve) => setTimeout(() => resolve(null), seconds * 1000).unref());
    const lines = await Promise.race([all, cap]);
    console.log(lines ? lines.join("\n") : `stopped waiting after ${seconds}s; the rest compile on first use`);
  } catch (error) {
    console.log(`warm-up skipped: ${error?.message ?? error}`);
  }
  console.log(`warm-up took ${Math.round((Date.now() - started) / 1000)}s`);
  console.log("::endgroup::");
}

await warmUp();

// One Playwright invocation per spec file, with the dev server checked in
// between. `next dev` compiles every route a runner touches into one
// long-lived process: measured on the admin runner, it passed 10 GB resident
// in twelve minutes, and the first full patient run stopped answering
// altogether at test 77 with nothing failing in the app. On a 16 GB CI
// machine that is shared with Postgres and Chromium, it is restarted when it
// grows past GATE_DEV_RSS_LIMIT_MB (default 9216) or stops answering --
// 6144 was tried first and restarted it after almost every file, since one
// browser spec alone takes it to 6.5-8.5 GB, doubling the patient runner's
// time for nothing --
// between files, never inside one, so no test sees a restart. Each file also
// gets its own report, which is what the verdict counts.
const RSS_LIMIT_MB = Number(process.env.GATE_DEV_RSS_LIMIT_MB) > 0 ? Number(process.env.GATE_DEV_RSS_LIMIT_MB) : 9216;
let current = server;
let restarts = 0;

function devServerRssMb() {
  const ps = spawnSync("ps", ["-eo", "rss=,args="], { encoding: "utf8" });
  return Math.round(
    (ps.stdout ?? "")
      .split("\n")
      .filter((line) => line.includes("next-server (v"))
      .reduce((kb, line) => kb + (Number.parseInt(line.trim(), 10) || 0), 0) / 1024
  );
}

// A health probe on a fresh connection every time. Node's fetch keeps the
// previous probe's socket alive, and reusing one the server has just closed
// fails with UND_ERR_SOCKET ("other side closed") against a server that is
// perfectly healthy -- which restarted it after nearly every spec file.
function probe(timeoutMs = 30_000) {
  return new Promise((resolve) => {
    const req = http.get(baseUrl, { agent: false, timeout: timeoutMs }, (res) => {
      res.resume();
      resolve({ ok: res.statusCode > 0, error: null });
    });
    req.on("timeout", () => req.destroy(new Error(`no answer in ${timeoutMs} ms`)));
    req.on("error", (error) => resolve({ ok: false, error: String(error?.code ?? error?.message ?? error) }));
  });
}

/** Resolves true once nothing answers on the port (up to 20s). */
async function portFree() {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (!(await probe(2_000)).ok) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

let lastAnswerError = null;
async function answers() {
  const result = await probe();
  lastAnswerError = result.error;
  return result.ok;
}

async function healthyServer() {
  const rss = devServerRssMb();
  if (current?.child && rss < RSS_LIMIT_MB && (await answers())) return true;
  const why = !current?.child
    ? "no server"
    : current.child.exitInfo
      ? `exited (code ${current.child.exitInfo.code}, signal ${current.child.exitInfo.signal}) at ${current.child.exitInfo.at}`
      : rss >= RSS_LIMIT_MB
        ? `${rss} MB resident, over ${RSS_LIMIT_MB}`
        : `not answering (${lastAnswerError})`;
  console.log(`::notice title=Dev server restart::${why}; restarting between spec files`);
  await stopDevServer(current);
  current = await startDevServer();
  restarts += 1;
  return Boolean(current.child);
}

async function runFiles(project, phase, files) {
  for (const file of files) {
    const stem = file.replace(/\.spec\.ts$/, "");
    if (!(await healthyServer())) {
      playwright.push({ project, phase: `${phase}-${stem}`, exitCode: null, report: null });
      continue;
    }
    playwright.push(await runPlaywright(project, `${phase}-${stem}`, [file], plan.playwrightShard[file]));
  }
}

try {
  for (const script of plan.scriptsBeforeSpecs) scripts.push(runScript(script));
  for (const p of plan.projects) await runFiles(p.project, "specs", p.files);
  for (const script of plan.scriptsAfterSpecs) scripts.push(runScript(script));
  // Destructive specs last, after every other check has read the schema.
  for (const p of plan.projects) await runFiles(p.project, "destructive", p.destructive);
} finally {
  await stopDevServer(current);
  try {
    fakeGateway?.kill("SIGTERM");
  } catch {
    // already gone
  }
  if (existsSync(fakeGatewayLog)) writeFileSync(fakeGatewayLog, sanitize(readFileSync(fakeGatewayLog, "utf8")));
}
if (restarts > 0) console.log(`dev server restarted ${restarts} time(s) between spec files`);

const denials = existsSync(egressLog) ? readFileSync(egressLog, "utf8").split("\n").filter(Boolean) : [];
const summary = summarize({ runner, manifest, preflight, plan, playwright, scripts, egressDenials: denials, identity: id });
if (!summary.passed) keepStackLogs();
finish(summary);
