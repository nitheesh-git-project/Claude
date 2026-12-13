# Company letterhead (A4 PDF template)

The MoveRestore letterhead used for legal and formal documents: design 3,
"Split header", chosen in December 2026 from six drafts. This folder holds the
**design only**, with no document wording and no generated PDFs. Drafted
documents and signed copies are kept in the owner's Google Drive, not in the
repository.

| File | What it is |
| --- | --- |
| `letterhead.mjs` | The header, footer band, page margins and print styles, plus a renderer (Playwright Chromium to A4 PDF). |
| `blank.html` | A blank page that shows each building block once, filled with placeholder words. Start a new document from a copy of it. |

## The design

- **Header, on every page:** the logo (`public/brand/moverestore-mark.png`),
  "MoveRestore Physiotherapy" in Plus Jakarta Sans Bold, and the tagline in
  tracked teal capitals on the left. Phone, email and website sit on the right
  behind a thin divider. A 2.5px teal rule runs underneath.
- **Footer, on every page:** a teal strip over an ink-coloured band. The band
  holds the registered office and CIN/GSTIN on one line, then the Grievance
  Officer, the document reference, the version and the date. "Page X of Y"
  sits on the right in light teal.
- **Page:** A4, with margins of 112px at the top, 78px at the bottom and 62px
  on each side. Body text is Inter 10.5pt in slate.
- **Colours:** teal `#0f766e`, ink `#1e293b`, body `#334155`, muted `#64748b`,
  rules `#e2e8f0`.
- **Fonts:** the app's own variable fonts from `src/app/fonts/`, embedded in
  the PDF, so it renders the same on any machine.

The registered office and CIN/GSTIN print as `[square-bracket]` placeholders
until the company facts are known. When they are, set them in `BRAND` in
`letterhead.mjs`, together with `src/lib/legal/legalFacts.ts`.

## Building blocks (CSS classes)

| Class | Use |
| --- | --- |
| `.kind` + `h1` + `.sub` | Title block: a small teal kind label (AGREEMENT, POLICY, DECLARATION), the title in capitals, and a subtitle. |
| `.meta` | A four-cell grid: reference, version, signed by, stamp paper. |
| `h2`, `p`, `ul`, `ol` | Section heading, justified paragraph, lists. |
| `.cl` | A numbered clause: `<div class="cl"><div class="n">1.</div><p><strong>Heading.</strong> Text</p></div>`. |
| `table` | A ruled table. Rows do not split across pages. |
| `.note` | An amber call-out for a note to counsel or the signer. |
| `.fields` | Fill-in lines: `<div><b>Label</b><i></i></div>`. |
| `.sig`, `.wit` | Signature lines (name and role under each) and two witness lines. |
| `.stamp` | A dashed box at the top of page 1 for stamp paper or an e-stamp certificate. |
| `.page-break` | Starts the element on a new page. |

## Rendering

```bash
node docs/legal/letterhead/letterhead.mjs my-doc.html my-doc.pdf --ref MRP/LGL/D1 --version "Draft 1.0" --date "13 December 2026"
```

The input can be a body fragment like `blank.html` or a whole HTML document;
either way the letterhead styles are added. `--ref`, `--version` and `--date`
print in the footer.

The script uses the Chromium named by `LETTERHEAD_CHROMIUM` if that is set,
then `/opt/pw-browsers/chromium` if it exists (cloud sessions), and otherwise
Playwright's own Chromium.

To render many documents in one run, or to combine them into one pack, import
`renderPdf`, `headerTemplate` and `footerTemplate` from `letterhead.mjs`. Merge
the PDFs afterwards with any PDF tool (pypdf works well and can add
bookmarks).

## Other letterheads

The in-app PDF exports (data export, Stats report) use their own letterhead,
drawn in `src/lib/pdfLetterhead.ts` (design 6 of the same set). It is a
separate design; keep it separate.
