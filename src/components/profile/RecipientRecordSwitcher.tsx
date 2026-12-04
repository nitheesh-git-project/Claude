import Link from "next/link";
import type { CareRecipientLite } from "@/lib/careRecipient";

/**
 * "Whose record is this?" for a chart that can hold more than one person's
 * (QA-Session-Scenarios M10-M11): a patient who books for a relative has the
 * relative's examinations and session notes filed under the relative, not
 * mixed into their own. Renders nothing for an account with no recipients,
 * so an ordinary chart is unchanged.
 */
export default function RecipientRecordSwitcher({
  basePath,
  accountName,
  recipients,
  activeId,
  unreadable = false,
}: {
  /** The page's own path, which the links add `?recipient=` to. */
  basePath: string;
  accountName: string;
  recipients: CareRecipientLite[];
  activeId: string | null;
  unreadable?: boolean;
}) {
  if (unreadable) {
    return (
      <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        We couldn&apos;t check whether this account also holds a family member&apos;s record, so the examinations shown
        may not be complete. Reload to try again.
      </p>
    );
  }
  if (recipients.length === 0) return null;
  const link = (id: string | null, label: string, sub: string) => {
    const active = id === activeId;
    return (
      <Link
        key={id ?? "self"}
        href={id ? `${basePath}?recipient=${id}` : basePath}
        aria-current={active ? "page" : undefined}
        data-testid={id ? `record-for-${id}` : "record-for-account-holder"}
        className={`inline-flex min-h-[44px] flex-col justify-center rounded-xl border px-4 py-1.5 text-sm font-semibold ${
          active ? "border-teal-600 bg-teal-50 text-teal-900" : "border-slate-300 bg-white text-slate-700 hover:border-teal-400"
        }`}
      >
        <span>{label}</span>
        <span className="text-xs font-normal text-slate-500">{sub}</span>
      </Link>
    );
  };
  return (
    <nav aria-label="Whose record" data-testid="recipient-record-switcher" className="rounded-2xl border border-slate-200 bg-white p-4">
      <p className="mb-2 text-sm font-bold text-slate-900">
        This account books for more than one person. Each person&apos;s examinations and session notes are kept
        separately.
      </p>
      <div className="flex flex-wrap gap-2">
        {link(null, accountName, "Account holder")}
        {recipients.map((r) =>
          link(r.id, r.full_name, `${r.relationship}${typeof r.age_years === "number" ? `, age ${r.age_years}` : ""}`)
        )}
      </div>
    </nav>
  );
}
