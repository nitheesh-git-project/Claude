// How a visitor reached /reset-password, judged from the address they landed
// on. The browser Supabase client (detectSessionInUrl) exchanges a PKCE
// "?code=" on its own while it initialises, which spends the code and strips
// it from the URL before the page's effect runs. The page's own exchange then
// fails, so "did my exchange succeed" cannot tell a reset link from a typed-in
// address. What the URL carried at first render can.

export interface RecoveryArrival {
  code: string | null;
  tokenHash: string | null;
  hashSaysRecovery: boolean;
  /**
   * True when the address looks like a reset link rather than a typed-in one.
   * Looks only -- never proof. A "?code=" anybody can type; what proves it is
   * `codeWasExchanged` below.
   */
  viaLink: boolean;
}

export const NO_RECOVERY_ARRIVAL: RecoveryArrival = {
  code: null,
  tokenHash: null,
  hashSaysRecovery: false,
  viaLink: false,
};

export function readRecoveryArrival(href: string, hash: string): RecoveryArrival {
  let params: URLSearchParams;
  try {
    params = new URL(href).searchParams;
  } catch {
    return NO_RECOVERY_ARRIVAL;
  }
  const code = params.get("code") || null;
  const tokenHash = params.get("token_hash") || null;
  const hashSaysRecovery = /(^|[#&])type=recovery(&|$)/.test(hash);
  return { code, tokenHash, hashSaysRecovery, viaLink: !!(code || tokenHash || hashSaysRecovery) };
}

/**
 * Whether the browser client really exchanged the code the page arrived with.
 * It removes "code" from the address only after a successful exchange; when it
 * has no matching verifier (the link was requested in another browser, or the
 * code is made up) it leaves the address alone and leaves any session that was
 * already here in place. So "the address had a code" plus "somebody is signed
 * in" is not a reset link -- it can be a signed-in person who typed one.
 * Read the address after `supabase.auth.initialize()` has settled and before
 * the page tidies it.
 */
export function codeWasExchanged(arrivalCode: string | null, currentHref: string): boolean {
  if (!arrivalCode) return false;
  try {
    return !new URL(currentHref).searchParams.has("code");
  } catch {
    return false;
  }
}
