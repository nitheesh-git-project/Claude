// /.well-known/security.txt (RFC 9116): where someone who finds a security
// hole in the site should write. Dependency-free so the format is tested.
//
// The address is the clinic's own contact email (Settings -> Brand & Contact
// Details) when one is set, and the /contact page always, so the file never
// names a placeholder. `Expires` is required and must be under a year away;
// it is computed, a fixed 180 days from when the file is served, so it can
// never lapse on a site nobody remembered to update.

import { hasRealEmail } from "./contactLinks";

export const SECURITY_TXT_VALID_DAYS = 180;

export function securityTxt(input: { origin: string; contactEmail: string; now: Date }): string {
  const origin = input.origin.replace(/\/$/, "");
  const expires = new Date(input.now.getTime() + SECURITY_TXT_VALID_DAYS * 24 * 60 * 60 * 1000);
  const lines: string[] = [];
  const email = input.contactEmail.trim();
  if (hasRealEmail(email)) lines.push(`Contact: mailto:${email}`);
  lines.push(`Contact: ${origin}/contact`);
  lines.push(`Expires: ${expires.toISOString().replace(/\.\d{3}Z$/, "Z")}`);
  lines.push("Preferred-Languages: en");
  lines.push(`Canonical: ${origin}/.well-known/security.txt`);
  return `${lines.join("\n")}\n`;
}
