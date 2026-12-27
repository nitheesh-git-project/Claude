"use client";

import { useId, useState } from "react";
import { isValidPhoneNumber } from "libphonenumber-js/min";
import { usePricing } from "@/components/pricing/PricingProvider";
import {
  COUNTRY_OPTIONS,
  composePhone,
  flagEmoji,
  splitStoredPhone,
  type CountryCode,
} from "@/lib/phoneNumber";

export default function PhoneNumberField({
  value,
  onChange,
  name = "phone",
  label = "Phone Number",
  required = false,
  labelClassName = "block font-semibold mb-1",
  defaultCountry,
}: {
  value: string;
  onChange: (value: string) => void;
  name?: string;
  label?: string;
  required?: boolean;
  labelClassName?: string;
  /** A fixed country for an empty field, instead of guessing from the
   *  browser and the visitor's location. The hospital referral form passes
   *  India: the clinic's patients are there, and a referring hospital's
   *  laptop set to US English guessed +1. */
  defaultCountry?: CountryCode;
}) {
  // Lazy initializers seed from the stored/initial value once, on first
  // render only - after that this component owns country/national itself
  // and pushes composed changes back up via onChange, so re-deriving from
  // the value prop on every parent re-render would fight the user's own
  // in-progress edits.
  const [country, setCountry] = useState<CountryCode>(() =>
    !value && defaultCountry ? defaultCountry : splitStoredPhone(value).country
  );
  const [national, setNational] = useState(() => splitStoredPhone(value).national);
  const [touched, setTouched] = useState(false);

  // An empty field's country is the visitor's own: the browser's guess
  // first (time zone, then language -- an "English (US)" phone in India
  // guessed US), then the country the site resolved from where they are
  // (the one prices use) as soon as it is known. Never over a stored number,
  // and never once the visitor has picked a country themselves.
  const { country: siteCountry, ready } = usePricing();
  const [pickedByHand, setPickedByHand] = useState(false);
  const [followedSite, setFollowedSite] = useState<string | null>(null);
  const known = COUNTRY_OPTIONS.some((c) => c.code === siteCountry);
  if (!defaultCountry && ready && known && !pickedByHand && !value && followedSite !== siteCountry) {
    setFollowedSite(siteCountry);
    if (country !== siteCountry) setCountry(siteCountry as CountryCode);
  }
  const inputId = useId();
  const errorId = `${inputId}-error`;

  const invalid = touched && national.length > 0 && !isValidPhoneNumber(national, country);

  return (
    <div>
      {label && (
        <label htmlFor={inputId} className={labelClassName}>
          {label}
        </label>
      )}
      <div className="flex gap-2">
        <select
          value={country}
          onChange={(e) => {
            const next = e.target.value as CountryCode;
            setPickedByHand(true);
            setCountry(next);
            onChange(composePhone(next, national));
          }}
          aria-label="Country code"
          className="p-3 rounded-xl border border-slate-300 bg-white shrink-0 w-32 sm:w-40"
        >
          {COUNTRY_OPTIONS.map((c) => (
            // Intl.DisplayNames resolves country names from whatever ICU
            // data the runtime has, which can differ slightly between the
            // server (Node) and the client browser for a handful of
            // countries (e.g. Falkland Islands) - a harmless text
            // difference, not a real bug, so tell React not to discard
            // and re-render the whole subtree over it.
            <option key={c.code} value={c.code} suppressHydrationWarning>
              {flagEmoji(c.code)} {c.name} (+{c.dialCode})
            </option>
          ))}
        </select>
        {/* The visible label names the pair as a whole, and htmlFor points it
            at the number box rather than the country select beside it (which
            carries its own aria-label). A caller that suppresses the label
            still has to name the control, or the field is announced as
            nothing at all. */}
        <input
          id={inputId}
          {...(label ? {} : { "aria-label": "Phone number" })}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          required={required}
          value={national}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, "");
            setNational(digits);
            onChange(composePhone(country, digits));
          }}
          // After the tap that left the box has landed: the message pushes the
          // form down, and shown at once it moved the button out from under it.
          onBlur={() => setTimeout(() => setTouched(true), 200)}
          maxLength={15}
          className={`w-full p-3 rounded-xl border ${
            invalid ? "border-red-400" : "border-slate-300"
          }`}
        />
      </div>
      {/* Mirrors the composed E.164 value under the original field name so
          uncontrolled (FormData-based) forms keep working unchanged. */}
      <input type="hidden" name={name} value={composePhone(country, national)} />
      {invalid && (
        <p id={errorId} className="text-red-600 font-semibold mt-1 text-xs">
          <i className="fa-solid fa-circle-exclamation mr-1"></i>
          Enter a valid phone number for{" "}
          {COUNTRY_OPTIONS.find((c) => c.code === country)?.name ?? country}
        </p>
      )}
    </div>
  );
}
