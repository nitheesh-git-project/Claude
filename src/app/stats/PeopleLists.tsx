"use client";

import { useId, useState } from "react";
import { rowActivationProps } from "@/lib/rowActivation";
import type { Pill, RegistrationRow, VisitorRow } from "@/lib/statsPeople";
import { useDialogChrome } from "@/lib/useDialogChrome";

// The two lists of people on the stats page and the sheet a row opens. The
// rows arrive ready to read from the server (statsPeople.ts), names already
// as initials unless an admin has shown them.

const PILL: Record<Pill["tone"], string> = { good: "good", wait: "wait", bad: "bad", plain: "" };

export function ResultPill({ pill }: { pill: Pill }) {
  return <span className={`st-pill ${PILL[pill.tone]}`}>{pill.text}</span>;
}

/** How many rows a long list opens on, and adds at each "Show more". */
const PAGE = 25;

/** A list that opens on its first rows; the rest are a press away, and the press says how many. */
function useMore<T>(rows: T[]) {
  const [shown, setShown] = useState(PAGE);
  const left = Math.max(0, rows.length - shown);
  return {
    rows: rows.slice(0, shown),
    more: left > 0 && (
      <button type="button" className="bx-pillbtn st-more" onClick={() => setShown(shown + PAGE)}>
        {`Show ${Math.min(PAGE, left)} more of ${left}`}
      </button>
    ),
  };
}

// On a phone a row folds into three lines, which takes the table's own roles away in some browsers: they are said outright.
function Table({ kind, heads, children }: { kind: string; heads: string[]; children: React.ReactNode }) {
  return (
    <table role="table" className={`st-list ${kind}`}>
      <thead role="rowgroup">
        <tr role="row">
          {heads.map((h) => (
            <th key={h} role="columnheader" scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup">{children}</tbody>
    </table>
  );
}

export function VisitorTable({ rows, label }: { rows: VisitorRow[]; label: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const list = useMore(rows);
  const person = rows.find((r) => r.key === open);
  return (
    <div role="group" aria-label={label}>
      <Table kind="people" heads={["Came at (IST)", "Who", "From where", "Came through", "Last thing they did", "Result"]}>
        {list.rows.map((r) => (
          <tr key={r.key} role="row" {...rowActivationProps<HTMLTableRowElement>(() => setOpen(r.key))} data-testid="stats-visitor">
            <td role="cell" className="at">
              <b>{r.time}</b>
              <small>{r.date}</small>
            </td>
            <td role="cell" className="who">
              <b>{r.who}</b>
              <small>{r.sub}</small>
            </td>
            <td role="cell" className="from">
              {r.place}
              <small>{r.device}</small>
            </td>
            <td role="cell" className="through">{r.source}</td>
            <td role="cell" className="did">
              <span>{r.last}</span>
              <small>{r.lastAt}</small>
            </td>
            <td role="cell" className="result">
              <ResultPill pill={r.result} />
            </td>
          </tr>
        ))}
      </Table>
      {list.more}
      {person && (
        <Sheet
          title={person.who}
          sub={person.sub}
          pill={person.result}
          facts={[
            ["Came on", `${person.date}, ${person.time} IST`],
            ["From where", person.place],
            ["Came through", person.source],
            ["Device", person.device],
            ["Stayed", person.stayed],
          ]}
          onClose={() => setOpen(null)}
        >
          <h3>What they did</h3>
          {person.steps.length ? (
            <ol className="st-path">
              {person.steps.map((s, i) => (
                <li key={i}>
                  <span>{s.at}</span>
                  <b>{s.text}</b>
                </li>
              ))}
            </ol>
          ) : (
            <p>They opened the website and did nothing more.</p>
          )}
        </Sheet>
      )}
    </div>
  );
}

export function RegistrationTable({ rows, label }: { rows: RegistrationRow[]; label: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const list = useMore(rows);
  const person = rows.find((r) => r.key === open);
  return (
    <div role="group" aria-label={label}>
      <Table kind="people reg" heads={["Registered (IST)", "Who", "As", "From where", "Came through", "What they did next", "Status"]}>
        {list.rows.map((r) => (
          <tr key={r.key} role="row" {...rowActivationProps<HTMLTableRowElement>(() => setOpen(r.key))} data-testid="stats-registration">
            <td role="cell" className="at">
              <b>{r.time}</b>
              <small>{r.date}</small>
            </td>
            <td role="cell" className="who">
              <b>{r.who}</b>
            </td>
            <td role="cell" className="as">{r.as}</td>
            <td role="cell" className="from">
              {/* On a phone the two share a line. */}
              <span className="as-too">{`${r.as}${r.place === "Not known" ? "" : " · "}`}</span>
              <span className={r.place === "Not known" ? "unknown" : undefined}>{r.place}</span>
            </td>
            <td role="cell" className="through">{r.source}</td>
            <td role="cell" className="did">
              <span>{r.next}</span>
            </td>
            <td role="cell" className="result">
              <ResultPill pill={r.status} />
            </td>
          </tr>
        ))}
      </Table>
      {list.more}
      {person && (
        <Sheet
          title={person.who}
          sub={person.as}
          pill={person.status}
          facts={[
            ["Registered on", `${person.date}, ${person.time} IST`],
            ["From where", person.place],
            ["Came through", person.source],
            ["Did next", person.next],
          ]}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

/** One person, in a panel at the side; on a phone it comes up from the bottom. */
function Sheet({ title, sub, pill, facts, onClose, children }: { title: string; sub: string; pill: Pill; facts: [string, string][]; onClose: () => void; children?: React.ReactNode }) {
  const head = useId();
  const { panelRef, dialogProps } = useDialogChrome({ onClose, labelledBy: head });
  return (
    <div className="st-sheetwrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onClick={(e) => e.stopPropagation()}>
      <div ref={panelRef} {...dialogProps} tabIndex={-1} className="st-sheet" data-testid="stats-person">
        <div className="st-sheethd">
          <div>
            <h2 id={head}>{title}</h2>
            <p>{sub}</p>
          </div>
          <button type="button" className="bx-iconbtn" aria-label="Close" onClick={onClose}>
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <ResultPill pill={pill} />
        <dl className="st-kv">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {children}
      </div>
    </div>
  );
}
