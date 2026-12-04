import { PDFDocument, type PDFPage, type RGB } from "pdf-lib";
import {
  LETTERHEAD_COLORS,
  beginLetterheadPage,
  finishLetterhead,
  layoutFor,
  letterheadContact,
  letterheadTagline,
  loadLetterhead,
  watermarkWord,
  type Letterhead,
  type LetterheadSpec,
} from "@/lib/pdfLetterhead";
import { unitForValue } from "@/lib/unitPlural";
import {
  PAIN_MAP_REGIONS,
  formatPainOutOfTen,
  getDefaultQuestionsForRegion,
  isPainMapRegion,
  mergeQuestionOverrides,
  type QuestionOverrideRow,
} from "@/lib/painMap";
import {
  formatAreaPainForText,
  parseAreaPain,
  parseMultiSelect,
  visibleQuestions,
  type IntakeQuestion,
} from "@/lib/conditionIntake";
import { toWinAnsi, toWinAnsiTidy, wrapText } from "@/lib/pdfText";
import type { ProgressExport } from "@/lib/progressExport";
import type { DiaryExport } from "@/lib/diaryExport";

// The patient's own copy of their record, as a document they can hand to
// another clinician -- which is what "export my data" actually means to a
// patient. It used to be a JSON download, which is only useful to a
// developer: nobody carries a JSON file to an orthopaedic appointment.
//
// Built with pdf-lib's standard fonts (no font file to ship, no headless
// browser to run). Those fonts can only encode WinAnsi, so every string
// goes through toWinAnsi() from pdfText -- a Devanagari name would
// otherwise throw at draw time and 500 the whole export.

// A4 portrait. The page furniture -- header, title block, footer band, the
// word up the right edge -- is the shared letterhead (pdfLetterhead.ts); this
// file lays the record out inside it.
const LAYOUT = layoutFor("portrait");
const MARGIN = LAYOUT.left;
const CONTENT_WIDTH = LAYOUT.contentWidth;
const INK = LETTERHEAD_COLORS.ink;
const MUTED = LETTERHEAD_COLORS.muted;
const RULE = LETTERHEAD_COLORS.rule;

export type HealthProfilePdfInput = {
  siteName: string;
  patientName: string;
  patientCode: string | null;
  patientEmail: string | null;
  /** For the header's Age / Gender and DOB. Either may be unknown. */
  patientDob?: string | null;
  patientGender?: string | null;
  /** Settings' tagline and contact details, for the letterhead. */
  tagline?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  exportedAt: Date;
  status: string;
  /** Which question set produced these answers. A clinician receiving
   *  this needs to know; the same PDF with a paediatric set and an
   *  orthopaedic one read as the same document otherwise. */
  specialtyLabel: string;
  /** Paediatric records are somebody speaking for someone else. Printed
   *  in the header block, where a receiving clinician looks for
   *  provenance. Derived in the export route so this module never learns
   *  question key names. */
  respondent?: { name: string; relationship: string } | null;
  /** The record is a family member's, booked by the account holder
   *  (profileSubject.ts). Printed as the person's name, with the account
   *  holder named as the booker. */
  subject?: { name: string; relationship: string; age: number } | null;
  questions: IntakeQuestion[];
  answers: Record<string, string>;
  /** Answers from a specialty this patient used to be recorded under.
   *  The screen shows the current specialty only, but an export handed to
   *  another clinician that silently loses the whole prior history is a
   *  clinical loss rather than a simplification. */
  earlierProfiles?: {
    specialtyLabel: string;
    entries: { label: string; value: string }[];
  }[];
  assessments: {
    region: string;
    side: string;
    pain_percent: number;
    submitted_by_role: string;
    answers: Record<string, string> | null;
    created_at: string;
  }[];
  /** Admin-edited question wording, keyed by region - the same key can
   *  carry different wording in two regions, so these can never be
   *  flattened into one list. */
  painMapOverridesByRegion: Record<string, QuestionOverrideRow[]>;
  documents: { title: string; document_type: string; taken_on: string | null; created_at: string }[];
  /** False for a non-orthopaedic profile: the Pain Map section is left
   *  out entirely rather than printed empty. */
  showExaminations: boolean;
  /** True for a neurological profile: its examination chart is printed in
   *  place of the Pain Map. Each exam arrives already as lines of text
   *  (`describeNeuroExamForText` in neuroExam.ts), so this module never
   *  learns a scale. */
  showNeuroExaminations?: boolean;
  neuroExams?: { created_at: string; submitted_by_role: string; lines: string[] }[];
  /** True for a paediatric profile: the LATEST paediatric examination is
   *  printed (milestones with seen or parent-reported, the GMFCS level, the
   *  equipment note), with the child's age line. Lines arrive as text
   *  (`describePedsExamForText` in pedsExam.ts), so this module never learns
   *  a milestone. Null `pedsExam` prints "No examinations recorded yet". */
  showPedsExamination?: boolean;
  pedsExam?: {
    created_at: string;
    submitted_by_role: string;
    lines: string[];
    /** Examinations before this one, on file and in the JSON export. */
    earlierCount: number;
  } | null;
  /** "14 months (11.7 months corrected, born at 30 weeks)", or a sentence
   *  saying why there is no age. */
  pedsAgeLine?: string | null;
  /** Clinicians' threshold note under the milestones. */
  pedsVerificationNote?: string | null;
  /** The goal, its steps and the measures table, already as text
   *  (`buildProgressExport` in progressExport.ts). Omitted only by callers
   *  that predate the measurement layer. */
  progress?: ProgressExport;
  /** The patient's diary as counts (diaryExport.ts), for a record whose
   *  profile kind keeps one. Null/absent prints nothing. */
  diary?: DiaryExport | null;
  /** Strength and balance care / Heart and lung rehabilitation (phase 6a):
   *  the fall-risk level with the rule that decided it, daily living and
   *  standing blood pressure, or the oxygen stop limit, the latest vitals,
   *  effort and the surgeon's precautions -- already as text
   *  (geriatricProfile.ts `geriatricExportSection`, cardioProfile.ts
   *  `cardioExportSection`), so this module never learns a rule. */
  conditionSection?: { heading: string; lines: string[]; note?: string | null } | null;
  /** "Ramesh, the patient's son, helps at home": the geriatric carer
   *  pre-step, printed in the header block beside the condition type. */
  carerLine?: string | null;
  /** The clinic's Health Profile layout (profileWidgets.ts `exportPlan`):
   *  a line naming the sections left out because the patient's own page does
   *  not show them, so an omission never reads as "none recorded". */
  layoutNote?: string | null;
  /** False when the clinic hides the answers from this patient's page. */
  showAnswers?: boolean;
  /** False when the clinic hides reports and scans from this patient's page. */
  showDocuments?: boolean;
};

// Renders one stored answer the way a person reads it, driven off the
// question's input type rather than its key -- so a neurological or
// paediatric scale gets the same treatment for free.
//
// Two gaps this closes. `area_pain` was dumped as raw JSON, which is
// unreadable in a document meant to be handed to another clinician; and a
// 0-10 answer was printed as a bare digit next to exam figures that ARE
// labelled, which is the "one pain scale on screen" rule the rest of the
// app follows.
function answerLines(question: IntakeQuestion, raw: string): string[] {
  const value = (raw ?? "").trim();
  if (!value) return [];
  if (question.inputType === "area_pain_list") {
    const regionLabel = new Map(PAIN_MAP_REGIONS.map((r) => [r.key as string, r.label]));
    const lines = formatAreaPainForText(parseAreaPain(value), (region) =>
      regionLabel.get(region) ?? region
    );
    return lines.length > 0 ? lines : ["None marked"];
  }
  if (question.inputType === "multi_select") {
    const picked = parseMultiSelect(value);
    return picked.length > 0 ? [picked.join(", ")] : [];
  }
  if (question.inputType === "scale_0_10") return [`${value} / 10`];
  return [value];
}

function formatDate(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

// A tiny top-down cursor over a growing list of pages. Everything below
// draws through this, so a section never has to know whether it fits.
class Cursor {
  private pages: PDFPage[] = [];
  y = 0;

  constructor(
    private doc: PDFDocument,
    private kit: Letterhead,
    private spec: LetterheadSpec
  ) {
    this.newPage();
  }

  private newPage() {
    const begun = beginLetterheadPage(this.doc, this.kit, this.spec, this.pages.length === 0);
    this.pages.push(begun.page);
    this.y = begun.y;
  }

  private page(): PDFPage {
    return this.pages[this.pages.length - 1];
  }

  allPages(): PDFPage[] {
    return this.pages;
  }

  space(amount: number) {
    this.y -= amount;
  }

  need(height: number) {
    // Keep clear of the footer strip drawn at the end.
    if (this.y - height < LAYOUT.bottom) this.newPage();
  }

  text(
    value: string,
    { size = 10, bold = false, display = false, color = INK, indent = 0, gap = 3 }: {
      size?: number;
      bold?: boolean;
      /** Plus Jakarta Sans, the application's heading face. */
      display?: boolean;
      color?: RGB;
      indent?: number;
      gap?: number;
    } = {}
  ) {
    const font = display ? this.kit.display : bold ? this.kit.bold : this.kit.regular;
    const lineHeight = size * 1.35;
    for (const line of wrapText(toWinAnsi(value), font, size, CONTENT_WIDTH - indent)) {
      this.need(lineHeight);
      this.y -= lineHeight;
      this.page().drawText(line, { x: MARGIN + indent, y: this.y, size, font, color });
    }
    this.y -= gap;
  }

  /**
   * One table row: each cell wraps inside its own column and the row is as
   * tall as its tallest cell. A row is never split across pages.
   */
  row(
    cells: { text: string; x: number; width: number }[],
    { size = 9, bold = false, color = INK, gap = 4 }: { size?: number; bold?: boolean; color?: RGB; gap?: number } = {}
  ) {
    const font = bold ? this.kit.bold : this.kit.regular;
    const lineHeight = size * 1.3;
    const wrapped = cells.map((c) => wrapText(toWinAnsi(c.text), font, size, c.width));
    const lines = Math.max(1, ...wrapped.map((w) => w.length));
    this.need(lines * lineHeight + gap);
    const top = this.y;
    wrapped.forEach((cellLines, i) => {
      cellLines.forEach((line, n) => {
        this.page().drawText(line, { x: MARGIN + cells[i].x, y: top - lineHeight * (n + 1), size, font, color });
      });
    });
    this.y = top - lines * lineHeight - gap;
  }

  rule() {
    this.need(10);
    this.y -= 6;
    this.page().drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: LAYOUT.right, y: this.y },
      thickness: 0.75,
      color: RULE,
    });
    this.y -= 8;
  }

  heading(value: string) {
    // Never leave a heading stranded at the foot of a page.
    this.need(46);
    this.space(8);
    this.text(value, { size: 12.5, display: true, gap: 2 });
    this.rule();
  }
}

export function healthProfilePdfFilename(patientName: string, patientCode: string | null): string {
  // "Priya Sharma" + "PT0042" -> "Priya_Sharma_PT0042.pdf". Anything a
  // filesystem or a Content-Disposition header would argue about is
  // stripped rather than escaped.
  const safe = (value: string) =>
    toWinAnsi(value)
      .replace(/[^A-Za-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
  const name = safe(patientName) || "Patient";
  const code = patientCode ? safe(patientCode) : "";
  return `${code ? `${name}_${code}` : name}.pdf`;
}

/** "34" from a date of birth, counted in the clinic's calendar; "" when unknown. */
function ageFromDob(dob: string | null | undefined, now: Date): string {
  if (!dob) return "";
  const born = new Date(dob);
  if (Number.isNaN(born.getTime())) return "";
  const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const [by, bm, bd] = day(born).split("-").map(Number);
  const [ny, nm, nd] = day(now).split("-").map(Number);
  let years = ny - by;
  if (nm < bm || (nm === bm && nd < bd)) years -= 1;
  return years >= 0 ? String(years) : "";
}

function genderLabel(gender: string | null | undefined): string {
  const g = (gender ?? "").trim();
  return g ? g.charAt(0).toUpperCase() + g.slice(1).toLowerCase() : "";
}

export async function buildHealthProfilePdf(input: HealthProfilePdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const kit = await loadLetterhead(doc);

  // A name in a script the standard fonts cannot encode leaves stray
  // spaces around whatever Latin part survives, so it is tidied once here
  // rather than every text run being whitespace-collapsed -- some of them
  // use double spaces as separators on purpose.
  const bookerName = toWinAnsiTidy(input.patientName, "Patient");
  // The person the record describes. For a family member that is not the
  // account holder: their name heads the document and the holder is the booker.
  const subjectName = input.subject ? toWinAnsiTidy(input.subject.name, "Family member") : null;
  const patientName = subjectName ?? bookerName;

  doc.setTitle(`Health profile - ${patientName}`);
  doc.setCreator(input.siteName);
  doc.setProducer(input.siteName);

  const age = ageFromDob(input.patientDob, input.exportedAt);
  const gender = genderLabel(input.patientGender);
  const spec: LetterheadSpec = {
    orientation: "portrait",
    siteName: input.siteName,
    tagline: letterheadTagline(input.tagline),
    contact: letterheadContact({ contactEmail: input.contactEmail, contactPhone: input.contactPhone }),
    // Unknown facts read "-" rather than being dropped, so the four columns
    // keep their places from one patient to the next.
    facts: [
      { label: "Name", value: patientName },
      // The account holder's age and date of birth are not the relative's.
      input.subject
        ? { label: "Age", value: `${input.subject.age}` }
        : { label: "Age / Gender", value: [age, gender].filter(Boolean).join(" / ") || "-" },
      { label: "DOB", value: input.subject ? "-" : input.patientDob ? formatDate(input.patientDob) : "-" },
      { label: "Patient ID", value: input.patientCode ?? "-" },
    ],
    createdLabel: "RECORD CREATED ON :",
    createdOn: formatDate(input.exportedAt),
    reportLabel: "DOCUMENT :",
    title: `${input.specialtyLabel} health profile`,
    subtitle: [patientName, input.subject ? null : input.patientEmail, `Intake status: ${input.status}`].filter(Boolean).join("  \u00B7  "),
    watermark: watermarkWord("Health profile"),
    notice: "Confidential medical information, shared at the patient's request. Not a diagnosis.",
  };
  const cur = new Cursor(doc, kit, spec);

  if (input.subject) {
    cur.text(
      `Health profile for ${patientName} (${toWinAnsiTidy(input.subject.relationship, "family member").toLowerCase()}, ${input.subject.age}). Booked by ${bookerName}, who holds the account.`,
      { size: 10, color: MUTED, gap: 1 }
    );
    if (input.subject.age < 18) {
      cur.text("Under 18. The booker confirmed they are the parent or legal guardian when they booked.", {
        size: 10,
        color: MUTED,
        gap: 1,
      });
    }
  }
  if (input.respondent) {
    cur.text(
      `Answered by ${toWinAnsiTidy(input.respondent.name, "a caregiver")}${
        input.respondent.relationship
          ? ` (${toWinAnsiTidy(input.respondent.relationship, "caregiver").toLowerCase()})`
          : ""
      }`,
      { size: 10, color: MUTED, gap: 1 }
    );
  }
  if (input.carerLine) cur.text(toWinAnsiTidy(input.carerLine, ""), { size: 10, color: MUTED, gap: 1 });
  if (input.layoutNote) cur.text(toWinAnsiTidy(input.layoutNote, ""), { size: 9, color: MUTED });

  if (input.showAnswers !== false) {
  cur.heading("What the patient told us");
  // Only the questions these answers ask: a follow-up the condition group
  // has since closed is kept on file, not printed as part of this record.
  const answered = visibleQuestions(input.questions, input.answers).filter((q) => (input.answers[q.key] ?? "").trim());
  if (answered.length === 0) {
    cur.text("No intake answers on record yet.", { size: 10, color: MUTED });
  } else {
    for (const question of answered) {
      cur.need(34);
      cur.text(question.label, { size: 9.5, bold: true, color: MUTED, gap: 1 });
      for (const line of answerLines(question, input.answers[question.key])) {
        cur.text(line, { size: 10.5, gap: 1 });
      }
      cur.space(6);
    }
  }

  if (input.earlierProfiles?.length) {
    for (const earlier of input.earlierProfiles) {
      cur.heading(`Earlier profile (${earlier.specialtyLabel.toLowerCase()})`);
      cur.text(
        "Recorded before this patient's condition type was changed. Kept for continuity; not shown on screen.",
        { size: 9, color: MUTED, gap: 6 }
      );
      for (const entry of earlier.entries) {
        cur.need(34);
        cur.text(entry.label, { size: 9.5, bold: true, color: MUTED, gap: 1 });
        cur.text(entry.value, { size: 10.5, gap: 7 });
      }
    }
  }
  }

  // The goal in the patient's own words, the steps towards it, and the
  // measures table. Already shaped to text, so this draws and never learns
  // the registry. A section is always printed: "nothing recorded yet" is a
  // fact a receiving clinician needs, and a heading that vanishes reads as
  // the section having been left out.
  if (input.progress) {
    const progress = input.progress;
    cur.heading("Goal and progress");
    // The phase and any overrule of the computed status are the treating
    // physiotherapist's own judgement, so they are printed with the date they
    // were made and, for an overrule, the reason given.
    cur.text(
      progress.care.phase
        ? `Current phase of care: ${progress.care.phase.name} (set ${progress.care.phase.setOn})`
        : "Current phase of care: not set",
      { size: 10, bold: !!progress.care.phase, gap: 2 }
    );
    if (progress.care.override) {
      cur.text(
        `Status overruled by the physiotherapist: ${progress.care.override.statusLabel} (${progress.care.override.setOn})`,
        { size: 10, bold: true, gap: 1 }
      );
      cur.text(`Reason: ${progress.care.override.reason}`, { size: 9, color: MUTED, gap: 6 });
    } else {
      cur.space(4);
    }
    // Only what a person wrote; the screen's generated wording is not a
    // clinician's statement and is never printed as one.
    if (progress.care.summary) {
      cur.text(
        `Where things stand (${progress.care.summary.byClinic ? "written by the clinic" : "written by the physiotherapist"}, ${progress.care.summary.setOn})`,
        { size: 9, bold: true, color: MUTED, gap: 1 }
      );
      for (const paragraph of progress.care.summary.text.split("\n").filter((line) => line.trim())) {
        cur.text(paragraph, { size: 10, gap: 1 });
      }
      cur.space(6);
    }
    if (progress.goal) {
      cur.text("Goal, in the patient's own words", { size: 9, bold: true, color: MUTED, gap: 1 });
      cur.text(`\u201C${progress.goal.text}\u201D`, { size: 12, bold: true, gap: 2 });
      cur.text(
        [progress.goal.status, progress.goal.targetDate ? `aiming for ${progress.goal.targetDate}` : null].filter(Boolean).join("  |  "),
        { size: 9, color: MUTED, gap: 6 }
      );
    } else {
      cur.text("No goal recorded yet.", { size: 10, color: MUTED });
    }

    if (progress.milestones.length > 0) {
      cur.space(4);
      cur.text("Steps towards the goal", { size: 9, bold: true, color: MUTED, gap: 2 });
      for (const step of progress.milestones) {
        cur.need(40);
        cur.text(`${step.title}  -  ${step.status}${step.when ? `, ${step.when.charAt(0).toLowerCase()}${step.when.slice(1)}` : ""}`, {
          size: 10,
          bold: true,
          indent: 12,
          gap: 1,
        });
        cur.text(step.criterion + (step.measure ? `  (measured by: ${step.measure})` : ""), { size: 9.5, indent: 12, gap: 4 });
      }
    } else if (progress.goal) {
      cur.text("No steps planned yet.", { size: 10, color: MUTED });
    }

    cur.space(6);
    cur.text("Measures", { size: 9, bold: true, color: MUTED, gap: 2 });
    if (progress.measures.length === 0) {
      cur.text("No measurements recorded yet.", { size: 10, color: MUTED });
    } else {
      // Shares of the content width, so the table follows the letterhead's
      // margins instead of assuming a page width.
      const share = [0.3, 0.2, 0.2, 0.12, 0.18];
      let at = 0;
      const cols = ["Measure", "First", "Latest", "Goal", "Change"].map((label, i) => {
        const col = { label, x: at, width: share[i] * CONTENT_WIDTH - 6 };
        at += share[i] * CONTENT_WIDTH;
        return col;
      });
      cur.need(60);
      cur.row(
        cols.map((c) => ({ text: c.label, x: c.x, width: c.width })),
        { size: 8.5, bold: true, color: MUTED, gap: 2 }
      );
      cur.rule();
      for (const m of progress.measures) {
        cur.row(
          [
            { text: m.name, x: cols[0].x, width: cols[0].width },
            { text: m.first, x: cols[1].x, width: cols[1].width },
            { text: m.now, x: cols[2].x, width: cols[2].width },
            { text: m.goal, x: cols[3].x, width: cols[3].width },
            { text: m.change, x: cols[4].x, width: cols[4].width },
          ],
          { size: 9, gap: 6 }
        );
      }
      cur.text(
        "Each reading is the newest taken at that review. A change inside the measurement error of a test is shown as no real change.",
        { size: 8, color: MUTED }
      );
    }
  }

  // Omitted entirely rather than printed with "not applicable" under it:
  // the Pain Map is an ORTHOPAEDIC instrument, and a heading with nothing
  // beneath it reads as missing data rather than an inapplicable section.
  if (input.showExaminations) {
  cur.heading("Examinations by the therapist");
  if (input.assessments.length === 0) {
    cur.text("No examinations recorded yet.", { size: 10, color: MUTED });
  } else {
    const regionLabel = new Map(PAIN_MAP_REGIONS.map((r) => [r.key as string, r.label]));
    for (const exam of input.assessments) {
      const side = exam.side === "na" ? "" : ` (${exam.side})`;
      cur.need(44);
      cur.text(
        `${regionLabel.get(exam.region) ?? exam.region}${side} - pain ${formatPainOutOfTen(exam.pain_percent)}`,
        { size: 11, bold: true, gap: 1 }
      );
      cur.text(`${formatDate(exam.created_at)}  |  recorded by the ${exam.submitted_by_role}`, {
        size: 9,
        color: MUTED,
        gap: 4,
      });
      const answers = exam.answers ?? {};
      const questions = isPainMapRegion(exam.region)
        ? mergeQuestionOverrides(
            getDefaultQuestionsForRegion(exam.region),
            input.painMapOverridesByRegion[exam.region] ?? []
          )
        : [];
      for (const question of questions) {
        const value = (answers[question.key] ?? "").toString().trim();
        if (!value) continue;
        cur.text(`${question.text}: ${value}`, { size: 10, indent: 12, gap: 1 });
      }
      cur.space(8);
    }
  }
  }

  if (input.conditionSection && input.conditionSection.lines.length > 0) {
    const section = input.conditionSection;
    cur.heading(toWinAnsiTidy(section.heading, "Safety and risk"));
    for (const line of section.lines) {
      cur.need(16);
      cur.text(toWinAnsiTidy(line, ""), { size: 10, gap: 2 });
    }
    if (section.note) cur.text(toWinAnsiTidy(section.note, ""), { size: 9, color: MUTED, gap: 4 });
  }

  // The diary, as counts only and always saying whose word it is. The route
  // refuses the whole export when the diary cannot be read, so what prints
  // here is the diary, not a part of it.
  if (input.diary) {
    const diary = input.diary;
    cur.heading("Diary kept by the patient");
    cur.text(
      "Counts only. These are the patient's own account (patient reported) unless a physiotherapist has confirmed them. Nothing the patient wrote in a note is printed here.",
      { size: 9, color: MUTED, gap: 4 }
    );
    if (diary.firstOn === null) {
      cur.text("Nothing has been written in the diary yet.", { size: 10, color: MUTED });
    } else {
      cur.text(`Entries from ${diary.firstOn} to ${diary.lastOn}.`, { size: 9, color: MUTED, gap: 4 });
      for (const line of diary.lines) {
        cur.need(30);
        cur.text(`${line.label}: ${line.total} ${unitForValue(line.unit, line.total)}`, { size: 11, bold: true, gap: 1 });
        cur.text(`${line.patientReported} patient reported, ${line.confirmed} confirmed by a physiotherapist`, { size: 9.5, indent: 12, gap: 4 });
      }
      if (diary.freezingWeeks.length > 0) {
        cur.space(2);
        cur.text("Freezing episodes by week (weeks with an entry; a blank week means nothing was written down)", { size: 9, bold: true, color: MUTED, gap: 2 });
        for (const w of diary.freezingWeeks) {
          cur.text(`Week of ${w.weekOf}: ${w.episodes}  (${w.confirmed ? "confirmed" : "patient reported"}${w.partial ? ", week in progress" : ""})`, { size: 9.5, indent: 12, gap: 1 });
        }
      }
    }
    cur.space(8);
  }

  if (input.showNeuroExaminations) {
    cur.heading("Neurological examinations by the therapist");
    const exams = input.neuroExams ?? [];
    if (exams.length === 0) {
      cur.text("No examinations recorded yet.", { size: 10, color: MUTED });
    } else {
      for (const exam of exams) {
        cur.need(44);
        cur.text(`Examination of ${formatDate(exam.created_at)}`, { size: 11, bold: true, gap: 1 });
        cur.text(`Recorded by the ${exam.submitted_by_role}`, { size: 9, color: MUTED, gap: 4 });
        for (const line of exam.lines) {
          const indented = line.startsWith("  ");
          cur.text(line.trim(), { size: 10, indent: indented ? 24 : 12, gap: 1 });
        }
        cur.space(8);
      }
    }
  }

  if (input.showPedsExamination) {
    cur.heading("Paediatric examination by the therapist");
    if (input.pedsAgeLine) cur.text(`Age: ${input.pedsAgeLine}`, { size: 10, gap: 4 });
    const exam = input.pedsExam ?? null;
    if (!exam) {
      cur.text("No examinations recorded yet.", { size: 10, color: MUTED });
    } else {
      cur.need(44);
      cur.text(`Latest examination, ${formatDate(exam.created_at)}`, { size: 11, bold: true, gap: 1 });
      cur.text(`Recorded by the ${exam.submitted_by_role}`, { size: 9, color: MUTED, gap: 4 });
      for (const line of exam.lines) {
        const indented = line.startsWith("  ");
        cur.text(line.trim(), { size: 10, indent: indented ? 24 : 12, gap: 1 });
      }
      if (exam.earlierCount > 0) {
        cur.space(2);
        cur.text(
          `${exam.earlierCount} earlier ${exam.earlierCount === 1 ? "examination is" : "examinations are"} on file.`,
          { size: 9, color: MUTED, gap: 1 }
        );
      }
      if (input.pedsVerificationNote) cur.text(input.pedsVerificationNote, { size: 8, color: MUTED, gap: 1 });
    }
    cur.space(8);
  }

  // Listed, not embedded: the files themselves live in storage and are
  // downloaded individually. A patient handing this to another clinician
  // still needs to see what is on file.
  if (input.showDocuments !== false) {
  cur.heading("Test reports and scans on file");
  if (input.documents.length === 0) {
    cur.text("No reports uploaded.", { size: 10, color: MUTED });
  } else {
    for (const document of input.documents) {
      const dated = document.taken_on ? `taken ${formatDate(document.taken_on)}` : `uploaded ${formatDate(document.created_at)}`;
      cur.text(`${document.title}  -  ${document.document_type}, ${dated}`, { size: 10, gap: 2 });
    }
  }
  }

  cur.space(10);
  cur.text(
    "This document is generated from the patient's own record. Clinicians' private session notes are not included.",
    { size: 8, color: MUTED }
  );

  finishLetterhead(cur.allPages(), kit, spec);

  return doc.save();
}
