"use client";

import { useState } from "react";
import type { BentoSection } from "@/lib/statsBento";
import { countText, pctOf, plural } from "@/lib/statsBentoBlocks";
import type { RegistrationRow, RegistrationsData, Shares, TodayData, TodayLine, VisitorRow, VisitorsData, VisitorTag } from "@/lib/statsPeople";
import type { SettingGroup } from "@/lib/statsSettings";
import { STATS_REPORTS } from "@/lib/statsReports";
import { RegistrationTable, ResultPill, VisitorTable } from "./PeopleLists";

// The stats page's own screens, beside its sections of cards: Today, the list
// of visitors, the list of registrations, the list of reports and the
// settings in use. Everything they show is worked out on the server
// (statsPeople.ts, statsSettings.ts); these only arrange, filter and search.

function Card({ title, sub, wide, testId, children }: { title: string; sub?: string; wide?: boolean; testId?: string; children: React.ReactNode }) {
  const id = `st-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <section className={`st-card${wide ? " wide" : ""}`} aria-labelledby={id} data-testid={testId}>
      <h2 id={id} tabIndex={-1}>{title}</h2>
      {sub && <p className="st-sub">{sub}</p>}
      {children}
    </section>
  );
}

function Unread({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="st-unread" role="status">
      <p>We couldn&apos;t read this just now, so it isn&apos;t shown.</p>
      <button type="button" className="bx-pillbtn" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

function Lines({ items, none }: { items: TodayLine[]; none: string }) {
  if (!items.length) return <p className="st-none">{none}</p>;
  return (
    <ul className="st-lines">
      {items.map((x, i) => (
        <li key={i}>
          <div>
            <b>{x.title}</b>
            <small>{x.sub}</small>
          </div>
          {x.pill ? <ResultPill pill={x.pill} /> : <strong>{x.right}</strong>}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- Today

const TILE_GOES: Record<string, BentoSection> = { visits: "visitors", registered: "registrations", here: "visitors" };

/** Who paid is on this same screen, and whole: somebody who paid may not be among the visitors we could follow. */
function showPayments() {
  const card = document.getElementById("st-payments-today");
  card?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  card?.focus({ preventScroll: true });
}

export function TodayScreen({ today, onGo, onRetry }: { today: TodayData; onGo: (s: BentoSection, show?: VisitorTag) => void; onRetry: () => void }) {
  return (
    <div className="st-today" data-testid="stats-today">
      <div className="st-tiles">
        {today.tiles.map((t) => (
          <button key={t.key} type="button" className="st-tile" onClick={() => (t.key === "paid" ? showPayments() : onGo(TILE_GOES[t.key], t.key === "here" ? "here" : undefined))} data-testid={`stats-tile-${t.key}`}>
            <span className="st-tilename">{t.label}</span>
            <strong>{t.value}</strong>
            <span className="st-tilesub">{t.sub}</span>
            <span className="st-go" aria-hidden="true">
              See who →
            </span>
          </button>
        ))}
      </div>
      <Card title="Latest visitors" sub="Newest first. Tap a person to see everything they did." wide testId="stats-latest">
        {!today.latest ? (
          <Unread onRetry={onRetry} />
        ) : today.latest.length ? (
          <>
            <VisitorTable rows={today.latest} label="Latest visitors" />
            {today.followed > today.latest.length && (
              <button type="button" className="bx-pillbtn st-more" onClick={() => onGo("visitors")}>
                {`See all ${countText(today.followed)}`}
              </button>
            )}
          </>
        ) : (
          <p className="st-none">Nobody we could follow yet today. A visitor shows here once they agree to analytics cookies.</p>
        )}
      </Card>
      <Card title="Needs you today" sub="What is waiting for somebody">
        {today.needs ? <Lines items={today.needs.items} none="Nothing is waiting." /> : <Unread onRetry={onRetry} />}
        {today.needs && today.needs.total > today.needs.items.length && <p className="st-note">{`And ${countText(today.needs.total - today.needs.items.length)} more.`}</p>}
      </Card>
      <Card title="Payments today" sub={today.payments ? plural(today.payments.total, "payment") : undefined}>
        {today.payments ? <Lines items={today.payments.items} none="No payment yet today." /> : <Unread onRetry={onRetry} />}
        {today.payments && today.payments.total > today.payments.items.length && (
          <button type="button" className="bx-pillbtn st-more" onClick={() => onGo("money")}>
            Open Money
          </button>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- Visitors

const SHOW: { key: VisitorTag | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "here", label: "Here now" },
  { key: "registered", label: "Registered" },
  { key: "paid", label: "Paid" },
  { key: "unpaid", label: "Started, didn't pay" },
  { key: "first", label: "First visit" },
  { key: "abroad", label: "Outside India" },
];

const wordsOf = (r: VisitorRow) => [r.who, r.sub, r.place, r.source, r.device, r.result.text, ...r.steps.map((s) => s.text)].join(" ").toLowerCase();

function Picks<K extends string>({ options, value, onPick, label }: { options: { key: K; label: string; n: number }[]; value: K; onPick: (k: K) => void; label: string }) {
  return (
    <div className="st-picks" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.key} type="button" className="bx-pick" aria-pressed={value === o.key} onClick={() => onPick(o.key)}>
          {o.label} <span>{countText(o.n)}</span>
        </button>
      ))}
    </div>
  );
}

/** A count shared out: its name, its number and its share, the largest first. */
function ShareList({ rows, others }: { rows: Shares; others: string }) {
  const total = rows.reduce((t, r) => t + r.value, 0);
  const few = rows.length > 6 ? [...rows.slice(0, 5), { label: `${countText(rows.length - 5)} ${others}`, value: rows.slice(5).reduce((t, r) => t + r.value, 0) }] : rows;
  const max = Math.max(1, ...few.map((r) => r.value));
  return (
    <ul className="st-shares">
      {few.map((r) => (
        <li key={r.label}>
          <span>{r.label}</span>
          <b>{`${countText(r.value)} · ${Math.round(pctOf(r.value, total))}%`}</b>
          <i aria-hidden="true">
            <i style={{ width: `${(r.value / max) * 100}%` }} />
          </i>
        </li>
      ))}
    </ul>
  );
}

export function VisitorsScreen({ data, show, onShow, onRetry }: { data: VisitorsData | null; show: VisitorTag | "all"; onShow: (k: VisitorTag | "all") => void; onRetry: () => void }) {
  const [query, setQuery] = useState("");
  if (!data) return <Card title="Who visited" wide><Unread onRetry={onRetry} /></Card>;
  const q = query.trim().toLowerCase();
  const of = (k: VisitorTag | "all") => (k === "all" ? data.rows : data.rows.filter((r) => r.tags.includes(k)));
  const list = of(show).filter((r) => !q || wordsOf(r).includes(q));
  return (
    <div className="st-people" data-testid="stats-visitors">
      {data.rows.length > 0 && (
        <div className="st-tools">
          <Picks label="Show" options={SHOW.map((o) => ({ ...o, n: of(o.key).length }))} value={show} onPick={onShow} />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a name, city or page" aria-label="Search visitors" />
        </div>
      )}
      <Card title="Who visited" sub="Newest first. Tap a person to see everything they did." wide>
        {list.length ? (
          <VisitorTable key={`${show}:${q}`} rows={list} label="Visitors" />
        ) : data.rows.length ? (
          <p className="st-none">Nobody matches. Try another word or “All”.</p>
        ) : (
          <p className="st-none">{data.total ? "Nobody we could follow in this time. A visitor shows here once they agree to analytics cookies." : "No visit in this time."}</p>
        )}
        {data.followed > data.rows.length && <p className="st-note">{`The newest ${countText(data.rows.length)} of ${countText(data.followed)}. Pick a shorter time to see the others.`}</p>}
      </Card>
      {data.notFollowed > 0 && (
        <p className="st-note" data-testid="stats-not-followed">
          {`${plural(data.notFollowed, "more visit")} ${data.notFollowed === 1 ? "has" : "have"} no row here: people who did not accept analytics cookies are counted in the ${countText(data.total)}, but not followed.`}
        </p>
      )}
      {data.recordStart && <p className="st-note">{`The list of visitors began on ${data.recordStart} IST. Nobody before that can be shown.`}</p>}
      {data.rows.length > 0 && (
        <>
          <Card title="Where they are" sub={`City and country, of the ${countText(data.followed)} above`}>
            <ShareList rows={data.places} others="other places" />
          </Card>
          <Card title="How they found you" sub={`Of the ${countText(data.followed)} above`}>
            <ShareList rows={data.sources} others="other sources" />
          </Card>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Registrations

type Role = RegistrationRow["role"] | "all";

export function RegistrationsScreen({ data, onRetry }: { data: RegistrationsData | null; onRetry: () => void }) {
  const [role, setRole] = useState<Role>("all");
  if (!data) return <Card title="Who registered" wide><Unread onRetry={onRetry} /></Card>;
  const list = role === "all" ? data.rows : data.rows.filter((r) => r.role === role);
  const options: { key: Role; label: string; n: number }[] = [
    { key: "all", label: "All", n: data.total },
    { key: "patient", label: "Patients", n: data.byRole.patient },
    { key: "therapist", label: "Therapists", n: data.byRole.therapist },
    { key: "hospital", label: "Hospitals", n: data.byRole.hospital },
  ];
  return (
    <div className="st-people" data-testid="stats-registrations">
      {data.total > 0 && (
        <div className="st-tools">
          <Picks label="Show" options={options} value={role} onPick={setRole} />
        </div>
      )}
      <Card title="Who registered" sub="Newest first. Where they came from is known only for people who agreed to analytics cookies." wide>
        {list.length ? <RegistrationTable key={role} rows={list} label="Registrations" /> : <p className="st-none">{data.total ? "Nobody of this kind in this time." : "Nobody registered in this time."}</p>}
        {data.total > data.rows.length && <p className="st-note">{`The newest ${countText(data.rows.length)} of ${countText(data.total)}. Pick a shorter time to see the others.`}</p>}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- Reports

export function ReportsList({ onOpen }: { onOpen: (id: string) => void }) {
  return (
    <div className="st-reports" data-testid="stats-reports">
      {STATS_REPORTS.map((g) => (
        <Card key={g.group} title={g.group}>
          <ul>
            {g.items.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => onOpen(r.id)}>
                  <b>{r.title}</b>
                  <small>{r.what}</small>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Settings in use

export function SettingsScreen({ groups, onRetry }: { groups: SettingGroup[] | null; onRetry: () => void }) {
  if (!groups) return <Card title="Settings" wide><Unread onRetry={onRetry} /></Card>;
  return (
    <div className="st-settings" data-testid="stats-settings">
      {groups.map((g) => (
        <Card key={g.title} title={g.title} wide>
          <table role="table" className="st-list set">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" scope="col">Setting</th>
                <th role="columnheader" scope="col">Set to</th>
                <th role="columnheader" scope="col">Changes these figures</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {g.rows.map((r) => (
                <tr key={r.name} role="row">
                  <td role="cell">{r.name}</td>
                  <td role="cell">
                    <ResultPill pill={{ text: r.value, tone: r.tone ?? "plain" }} />
                  </td>
                  <td role="cell">{r.changes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ))}
    </div>
  );
}
