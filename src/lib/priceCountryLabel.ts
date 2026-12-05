// The sentence beside a price that says which country and currency it was
// made for (QA Payment K7).
//
// A signed-in patient is priced for the country on their account -- the
// calling code of their phone number -- not for where their IP address is, so
// a traveller or someone on a VPN is deliberately charged the home price
// (accountCountry.ts). That is right, and it is also surprising the first
// time, so the price says what it was made for and offers a way out for the
// person whose account is simply wrong (K8).
//
// Dependency-free apart from the country table, so it is unit-tested.

import { COUNTRIES, HOME_COUNTRY, HOME_CURRENCY } from "@/lib/countryPricing";

export type PriceCountryLabel = {
  /** "Price for United States (USD)". */
  text: string;
  country: string;
  currency: string;
};

/**
 * @param country  the ISO code the server priced the request for
 * @param currency the currency the figures are printed in -- the country
 *                 row's own, or rupees when the country is not priced locally
 */
export function priceCountryLabel(country: string | null | undefined, currency: string | null | undefined): PriceCountryLabel {
  const code = (country ?? HOME_COUNTRY).toUpperCase();
  const name = code === HOME_COUNTRY ? "India" : COUNTRIES.find((c) => c.code === code)?.name ?? code;
  const shown = currency || HOME_CURRENCY;
  return { text: `Price for ${name} (${shown})`, country: code, currency: shown };
}

/** Where "Wrong country?" goes: the patient's own profile, where a phone
 *  number change is requested. The account's country *is* its phone's calling
 *  code, so correcting the country means correcting the number -- through
 *  the review every phone change already goes through, which is what keeps
 *  the audit trail (profile_change_requests, then the admin activity log). */
export const WRONG_COUNTRY_HREF = "/patient/dashboard/profile";
