// A password in front of the staging site.
//
// staging.moverestorephysio.com carries test data and the debug bar, and it
// serves the same pages as production, so it must be reachable only by the
// owner, the testers and the stakeholders they give the password to. Vercel's
// own protection needs a paid plan to let outsiders in, so the gate lives in
// the app: `src/proxy.ts` asks this module about every request.
//
// It is **off unless `STAGING_GATE_PASSWORD` is set**. Production never has
// that variable, so production cannot be gated by accident, and CI (which runs
// against a local server with no such variable) is untouched.
//
// One shared password, changed in Vercel whenever the owner wants. The signed
// cookie is keyed on the password itself, so changing it signs everybody out
// without a second setting to forget.
//
// Three kinds of caller must get through without a password, and each is
// authenticated by its own secret at the route:
//   - the three machine routes (`MACHINE_ROUTES`): Razorpay's and Meta's
//     webhooks (HMAC signature) and the scheduled sweep (`CRON_SECRET`);
//   - the unlock route itself;
//   - a script that sends `x-staging-access: <STAGING_BYPASS_TOKEN>` (the
//     staging smoke check, the load test).
// `stagingGate.test.ts` fails if a route that checks a webhook signature or
// `CRON_SECRET` is not on that list, so a new webhook cannot silently break
// when the gate is on.
//
// Dependency-free (Web Crypto only) so the rules are unit-tested.

export const STAGING_GATE_COOKIE = "mr_staging_access";
export const STAGING_BYPASS_HEADER = "x-staging-access";
export const STAGING_GATE_COOKIE_DAYS = 14;

/** Exact paths that must answer without the password. */
const MACHINE_EXACT = ["/api/razorpay/webhook", "/api/whatsapp/webhook", "/api/staging-gate"];
/** Path prefixes that must answer without the password. */
const MACHINE_PREFIXES = ["/api/cron/"];

export type GateEnv = { password?: string | null; bypassToken?: string | null };

export function gateEnvFrom(env: Record<string, string | undefined>): GateEnv {
  return { password: env.STAGING_GATE_PASSWORD, bypassToken: env.STAGING_BYPASS_TOKEN };
}

export function gateEnabled(env: GateEnv): boolean {
  return (env.password ?? "").trim().length > 0;
}

export function isMachineRoute(pathname: string): boolean {
  return MACHINE_EXACT.includes(pathname) || MACHINE_PREFIXES.some((p) => pathname.startsWith(p));
}

/** Compares two strings in time that depends on their length, not on where
 *  they first differ. */
export function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export function passwordMatches(input: unknown, password: string): boolean {
  return typeof input === "string" && input.length > 0 && safeEqual(input.trim(), password.trim());
}

async function hmacHex(key: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, enc.encode(message)));
  return [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** `<expiry ms>.<signature>`, signed with the password so a new password
 *  invalidates every cookie issued under the old one. */
export async function issueGateCookie(password: string, nowMs: number): Promise<string> {
  const expires = nowMs + STAGING_GATE_COOKIE_DAYS * 24 * 60 * 60 * 1000;
  return `${expires}.${await hmacHex(password.trim(), `mr-staging|${expires}`)}`;
}

export async function gateCookieValid(value: string | null | undefined, password: string, nowMs: number): Promise<boolean> {
  if (!value) return false;
  const dot = value.indexOf(".");
  if (dot < 1) return false;
  const expires = Number(value.slice(0, dot));
  if (!Number.isFinite(expires) || expires <= nowMs) return false;
  const expected = await hmacHex(password.trim(), `mr-staging|${expires}`);
  return safeEqual(value.slice(dot + 1), expected);
}

export type GateDecision = "allow" | "challenge_page" | "deny_api";

export async function gateDecision(args: {
  pathname: string;
  cookie: string | null | undefined;
  bypassHeader: string | null | undefined;
  env: GateEnv;
  nowMs: number;
}): Promise<GateDecision> {
  const { pathname, env } = args;
  if (!gateEnabled(env)) return "allow";
  if (isMachineRoute(pathname)) return "allow";
  const token = (env.bypassToken ?? "").trim();
  if (token && args.bypassHeader && safeEqual(args.bypassHeader.trim(), token)) return "allow";
  if (await gateCookieValid(args.cookie, env.password as string, args.nowMs)) return "allow";
  return pathname.startsWith("/api/") ? "deny_api" : "challenge_page";
}

/** The page a visitor without the password sees, in the same spot they asked
 *  for: after the password is accepted the page reloads in place, so a link
 *  with a token in its address (a password-reset email) keeps it. */
export function gatePageHtml(siteName: string): string {
  const name = siteName.replace(/[<>&"]/g, "");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>Private preview</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;color:#1e293b;font-family:Inter,system-ui,-apple-system,Segoe UI,sans-serif;padding:16px}
main{width:100%;max-width:380px;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px;box-shadow:0 8px 24px rgba(15,23,42,.08)}
h1{font-size:20px;margin:0 0 6px}p{margin:0 0 18px;color:#64748b;font-size:14px;line-height:1.5}
label{display:block;font-size:13px;font-weight:600;margin-bottom:6px}
input{width:100%;font:inherit;padding:12px;border:1px solid #cbd5e1;border-radius:10px}
button{margin-top:14px;width:100%;font:inherit;font-weight:600;padding:12px;border:0;border-radius:10px;background:#0f766e;color:#fff;cursor:pointer}
button:disabled{opacity:.6}#err{min-height:20px;margin-top:10px;font-size:13px;color:#b91c1c}
</style></head><body><main>
<h1>${name}</h1><p>This is a private test site. Enter the access password you were given.</p>
<form id="f"><label for="p">Access password</label>
<input id="p" type="password" autocomplete="current-password" autofocus required maxlength="200">
<button id="b" type="submit">Continue</button><div id="err" role="alert" aria-live="polite"></div></form>
<script>
var f=document.getElementById("f"),e=document.getElementById("err"),b=document.getElementById("b");
f.addEventListener("submit",function(ev){ev.preventDefault();e.textContent="";b.disabled=true;
fetch("/api/staging-gate",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({password:document.getElementById("p").value})})
.then(function(r){return r.json().catch(function(){return{}}).then(function(j){return{ok:r.ok,j:j}})})
.then(function(x){if(x.ok){location.reload()}else{e.textContent=x.j.error||"That didn't work. Please try again.";b.disabled=false}})
.catch(function(){e.textContent="No internet connection. Please connect to the internet and try again.";b.disabled=false})});
</script></main></body></html>`;
}
