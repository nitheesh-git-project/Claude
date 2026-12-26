import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PersonPicture from "@/components/exercises/PersonPicture";
import ScenePicture, { poseAt, REPEAT_MS, sceneMoves } from "@/components/exercises/ScenePicture";
import { jointsOf } from "@/components/exercises/figure";
import { sceneOf } from "@/components/exercises/scenes";
import { CHECK_TESTS } from "@/lib/checkLibrary";
import { SESSION_PROTOCOLS, containsClinicWord } from "@/lib/sessionProtocols";
import { CHECK_PICTURE_LABELS, HELD_PICTURES, PERSON_PICTURES, STEP_PICTURES, personPictureLabel, pictureMoves, shownPicture } from "@/lib/stepPictures";

const steps = [...SESSION_PROTOCOLS.flatMap((p) => p.steps), ...CHECK_TESTS.map((t) => t.step)];
const isScale = (picture: string) => picture.startsWith("scale_");

describe("the picture on each step of a guided check", () => {
  it("gives every step its own movement, so a new or renamed step is noticed", () => {
    expect([...new Set(steps.filter((s) => !isScale(s.patientPicture) && !STEP_PICTURES[s.title]).map((s) => s.title))]).toEqual([]);
  });

  it("names no step that no check has", () => {
    const titles = new Set([...steps.map((s) => s.title), "All done"]);
    expect(Object.keys(STEP_PICTURES).filter((t) => !titles.has(t))).toEqual([]);
  });

  it("falls back to the position for a step it does not know", () => {
    expect(shownPicture({ title: "Something new", picture: "walking" }).pictures).toEqual(["walking"]);
    expect(shownPicture({ title: "Something new", picture: "standing" }).pictures).toEqual(["standing"]);
  });

  it("shows the numbers on a step that asks for one, with the movement when there is one", () => {
    expect(shownPicture({ title: "Pain score", picture: "scale_0_10" })).toMatchObject({ scale: "scale_0_10", pictures: [] });
    expect(shownPicture({ title: "Everyday tasks", picture: "scale_0_4" })).toMatchObject({ scale: "scale_0_4", pictures: [] });
    expect(shownPicture({ title: "Squeeze a rolled towel", picture: "scale_0_10" })).toMatchObject({ scale: "scale_0_10", pictures: ["towel_squeeze"] });
  });

  it("moves while the step is explained and done, and rests when it is over", () => {
    const text = { progress: "Step 2 of 9", title: "Knee bend", line: "Slide your heel.", picture: "lying" as const };
    expect(pictureMoves({ text, phase: "ready" })).toBe(true);
    expect(pictureMoves({ text, phase: "go" })).toBe(true);
    for (const phase of ["done", "rest", "paused"] as const) expect(pictureMoves({ text, phase }), phase).toBe(false);
    expect(shownPicture(text, "done")).toMatchObject({ pictures: ["resting"], scale: null });
    expect(pictureMoves({ text: { ...text, title: "Pain score", picture: "scale_0_10" }, phase: "go" })).toBe(false);
    expect(pictureMoves({ text: { ...text, title: "Safety check", picture: "talking" }, phase: "ready" })).toBe(false);
  });
});

describe("the pictures", () => {
  it("describe themselves in short, plain words", () => {
    for (const [key, label] of Object.entries(CHECK_PICTURE_LABELS)) {
      expect(label.length, key).toBeGreaterThan(10);
      expect(label.length, key).toBeLessThanOrEqual(90);
      expect(containsClinicWord(label), key).toBeNull();
    }
  });

  it("each draw, still and at every point of their movement, with no broken number", () => {
    for (const key of PERSON_PICTURES) {
      const html = renderToStaticMarkup(createElement(PersonPicture, { picture: key, label: personPictureLabel(key), playing: true }));
      expect(html, key).toContain(`data-picture="${key}"`);
      expect(html, key).toContain('data-moving="false"');
      expect(html, key).not.toMatch(/NaN|undefined|Infinity/);
    }
  });

  it("stay whole at every moment of the movement", () => {
    for (const key of PERSON_PICTURES) {
      for (let ms = 0; ms < REPEAT_MS; ms += 300) {
        const html = renderToStaticMarkup(createElement("svg", null, createElement(ScenePicture, { scene: key, ms })));
        expect(html, `${key} at ${ms}`).not.toMatch(/NaN|undefined|Infinity/);
      }
    }
  });

  it("swing no arm through the floor on a mat", () => {
    for (const key of ["dead_bug", "stick_raise", "open_book", "side_lying_rotation", "press_up_tummy"] as const) {
      for (let ms = 0; ms < REPEAT_MS; ms += 100) {
        for (const arm of jointsOf(poseAt(sceneOf(key), ms).pose).arms) expect(arm.end[1], `${key} at ${ms}`).toBeLessThan(2);
      }
    }
  });

  it("move, all but the ones that are a held position", () => {
    expect(PERSON_PICTURES.filter((k) => !sceneMoves(k)).sort()).toEqual([...HELD_PICTURES].sort());
  });
});
