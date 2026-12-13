// The clinic's business details in the format search engines read
// (schema.org JSON-LD), printed once, on the home page.
//
// Dependency-free so the one rule that matters is tested without rendering:
// **only facts the clinic has actually filled in are published.** The
// shipped phone and WhatsApp numbers are "+91 XXXXX XXXXX" placeholders, and
// an address, opening hours or a rating are not settings at all -- so none
// of those appear unless they are real. A search engine shows what this
// says as fact, next to the clinic's name; a placeholder there is worse than
// a gap, and an invented rating is a policy violation as well as a lie.

import { digitsOnly, hasRealEmail, hasRealPhone } from "./contactLinks";

export interface ClinicFacts {
  origin: string;
  siteName: string;
  siteDescription: string;
  contactEmail: string;
  contactPhone: string;
  /** Profile URLs already checked by socialLinks.ts. */
  socialProfiles: string[];
}

type JsonLd = Record<string, unknown>;

export function clinicJsonLd(facts: ClinicFacts): JsonLd {
  const origin = facts.origin.replace(/\/$/, "");
  const clinicId = `${origin}/#clinic`;
  const clinic: JsonLd = {
    // A MedicalBusiness subtype: the most specific type that is true.
    "@type": "Physiotherapy",
    "@id": clinicId,
    name: facts.siteName,
    url: `${origin}/`,
    logo: `${origin}/brand/app-icon-512.png`,
    image: `${origin}/opengraph-image`,
    description: facts.siteDescription,
  };
  if (hasRealEmail(facts.contactEmail)) clinic.email = facts.contactEmail.trim();
  if (hasRealPhone(facts.contactPhone)) clinic.telephone = digitsOnly(facts.contactPhone, true);
  if (facts.socialProfiles.length > 0) clinic.sameAs = facts.socialProfiles;

  return {
    "@context": "https://schema.org",
    "@graph": [
      clinic,
      {
        "@type": "WebSite",
        "@id": `${origin}/#website`,
        name: facts.siteName,
        url: `${origin}/`,
        publisher: { "@id": clinicId },
        inLanguage: "en-IN",
      },
    ],
  };
}

/**
 * The JSON for an inline `<script type="application/ld+json">`. Every `<` is
 * escaped, so a clinic name or description containing `</script>` cannot
 * close the tag and run as markup.
 */
export function jsonLdScriptBody(data: JsonLd): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
