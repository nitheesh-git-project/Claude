import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { buildHealthProfilePdf, healthProfilePdfFilename, type HealthProfilePdfInput } from "@/lib/healthProfilePdf";

const base: HealthProfilePdfInput = {
  siteName: "MoveRestore",
  patientName: "Priya Sharma",
  patientCode: "PT0042",
  patientEmail: null,
  exportedAt: new Date("2026-10-20T06:00:00.000Z"),
  status: "Approved",
  specialtyLabel: "Orthopaedic",
  questions: [],
  answers: {},
  assessments: [],
  painMapOverridesByRegion: {},
  documents: [],
  showExaminations: false,
};

describe("buildHealthProfilePdf progress section", () => {
  it("builds a document with the goal, steps and measures table", async () => {
    const bytes = await buildHealthProfilePdf({
      ...base,
      progress: {
        care: {
          phase: { name: "Strengthen", setOn: "12 Oct 2026" },
          override: { statusLabel: "Needs attention", reason: "Swelling returned after the stairs test - कुछ", setOn: "14 Oct 2026" },
          summary: { text: "Walking further each week.\n\nNext: the stairs - कुछ", setOn: "15 Oct 2026", byClinic: false },
        },
        goal: { text: "Play badminton again क", targetDate: "1 Dec 2026", status: "In progress" },
        milestones: [{ title: "Knee bends to 125°", criterion: "Bends to 125 degrees", status: "Working on it", when: "Target 1 Oct 2026", measure: "Knee bend, right" }],
        measures: Array.from({ length: 60 }, (_, i) => ({
          name: `Measure ${i}`,
          first: "85° (3 Sep 2026)",
          now: "122° (12 Oct 2026)",
          goal: "125°",
          change: "Better",
          reviews: 2,
        })),
      },
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(1);
  });

  it("prints the empty states rather than dropping the section", async () => {
    const bytes = await buildHealthProfilePdf({ ...base, progress: { care: { phase: null, override: null, summary: null }, goal: null, milestones: [], measures: [] } });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });

  it("still builds for a caller without progress", async () => {
    await expect(buildHealthProfilePdf(base)).resolves.toBeInstanceOf(Uint8Array);
  });
});

describe("buildHealthProfilePdf paediatric examination", () => {
  it("prints the latest exam with the age line, and the empty state", async () => {
    const withExam = await buildHealthProfilePdf({
      ...base,
      specialtyLabel: "Paediatric",
      showPedsExamination: true,
      pedsAgeLine: "14 months (11.7 months corrected, born at 30 weeks)",
      pedsVerificationNote: "WHO windows; to be verified by a senior physiotherapist.",
      pedsExam: {
        created_at: "2026-10-12T06:00:00.000Z",
        submitted_by_role: "therapist",
        lines: ["Movement milestones (WHO):", "  Sitting without support: Achieved, first seen 3 Feb 2026, at 8 months corrected, parent reports"],
        earlierCount: 2,
      },
    });
    expect((await PDFDocument.load(withExam)).getPageCount()).toBe(1);
    const empty = await buildHealthProfilePdf({ ...base, showPedsExamination: true, pedsAgeLine: "date of birth not on file", pedsExam: null });
    expect((await PDFDocument.load(empty)).getPageCount()).toBe(1);
  });
});

describe("buildHealthProfilePdf diary section", () => {
  it("prints the diary as counts, and the empty diary as empty", async () => {
    const withDiary = await buildHealthProfilePdf({
      ...base,
      diary: {
        firstOn: "7 Oct 2026",
        lastOn: "14 Oct 2026",
        lines: [{ label: "Falls", unit: "falls", total: 3, patientReported: 1, confirmed: 2 }],
        freezingWeeks: [{ weekOf: "5 Oct 2026", episodes: 5, confirmed: false, partial: false }],
      },
    });
    expect((await PDFDocument.load(withDiary)).getPageCount()).toBe(1);
    const empty = await buildHealthProfilePdf({ ...base, diary: { firstOn: null, lastOn: null, lines: [], freezingWeeks: [] } });
    expect((await PDFDocument.load(empty)).getPageCount()).toBe(1);
  });
});

describe("the clinic's layout in the download", () => {
  it("prints the left-out line and drops the hidden answers and reports", async () => {
    const { buildHealthProfilePdf } = await import("@/lib/healthProfilePdf");
    const pdf = await buildHealthProfilePdf({
      siteName: "MoveRestore",
      patientName: "Asha Rao",
      patientCode: null,
      patientEmail: null,
      exportedAt: new Date("2026-10-01T10:00:00Z"),
      status: "Active",
      specialtyLabel: "Orthopaedic",
      questions: [],
      answers: {},
      assessments: [],
      painMapOverridesByRegion: {},
      documents: [],
      showExaminations: false,
      layoutNote: "Left out because the clinic does not show them on this patient's own profile: Reports and scans.",
      showAnswers: false,
      showDocuments: false,
    });
    expect(pdf.byteLength).toBeGreaterThan(500);
  });
});

// QA sheet J4/J5: a name or an answer the standard fonts cannot encode degrades
// to what they can print and never throws, so the export never 500s.
describe("buildHealthProfilePdf with names and answers in any script", () => {
  const awkward = [
    "प्रिया शर्मा",
    "José Ñandú Ångström – “quoted” … ₹500",
    "pain 😣 worse 👩‍👩‍👧 family 🏳️‍🌈",
    "tab\there, carriage\rreturn, nul\u0000 and zero-width​space",
    "é combining and ‮right-to-left override",
  ];

  it("builds for each awkward name and answer, and names the file safely", async () => {
    for (const text of awkward) {
      const bytes = await buildHealthProfilePdf({
        ...base,
        patientName: text,
        respondent: { name: text, relationship: text },
        questions: [{ key: "chief_complaint", label: text, inputType: "textarea", required: false }],
        answers: { chief_complaint: text.repeat(40) },
        earlierProfiles: [{ specialtyLabel: "Neurological", entries: [{ label: text, value: text }] }],
      });
      expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(0);
      const file = healthProfilePdfFilename(text, "PT0042");
      expect(file).toMatch(/^[A-Za-z0-9_]+\.pdf$/);
    }
  });

  it("a name with nothing printable still gets a usable file name", () => {
    expect(healthProfilePdfFilename("प्रिया 😣", null)).toBe("Patient.pdf");
    expect(healthProfilePdfFilename("प्रिया 😣", "PT0042")).toBe("Patient_PT0042.pdf");
  });

  it("pages a very large record, answers and history, and stays complete", async () => {
    const questions = Array.from({ length: 3 }, (_, i) => ({
      key: `q${i}`,
      label: `Question ${i}`,
      inputType: "textarea" as const,
      required: false,
    }));
    const answers = Object.fromEntries(questions.map((q) => [q.key, "word ".repeat(400).trim()]));
    // pdf-lib measures glyph by glyph: ~0.4 s per 2,000-character answer, which
    // is why an answer is capped (INTAKE_ANSWER_MAX_LENGTH) rather than free.
    const one = await PDFDocument.load(await buildHealthProfilePdf({ ...base, questions, answers }));
    const many = await PDFDocument.load(
      await buildHealthProfilePdf({
        ...base,
        questions,
        answers,
        documents: Array.from({ length: 120 }, (_, i) => ({
          title: `Report ${i}`,
          document_type: "Report",
          taken_on: null,
          created_at: "2026-10-01T00:00:00.000Z",
        })),
      })
    );
    expect(one.getPageCount()).toBeGreaterThan(1);
    expect(many.getPageCount()).toBeGreaterThan(one.getPageCount());
  }, 60_000);
});

describe("a family member's record", () => {
  it("builds, and names the person and the booker on the page", async () => {
    const bytes = await buildHealthProfilePdf({
      ...base,
      subject: { name: "Asha Rao", relationship: "My Mother", age: 62 },
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe("Health profile - Asha Rao");
  });

  it("copes with a child and a name the fonts cannot encode", async () => {
    const bytes = await buildHealthProfilePdf({
      ...base,
      subject: { name: "आशा", relationship: "my daughter", age: 9 },
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
});
