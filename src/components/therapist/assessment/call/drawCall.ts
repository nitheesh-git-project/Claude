import type { Pt } from "@/lib/angleMeasure";
import { PICTURE_ASPECT, VIEW_FRAME_SHARE, type Box } from "@/lib/callMeasure";

// What is drawn over the patient's picture while measuring on the call: the
// limb's own line, the straight line it is measured from, the arc between
// them and the number at the joint. The physiotherapist's panel and the
// patient view draw the same thing, so both are looking at one picture.

const LIMB = "#5eead4";
const OUTLINE = "#0f172a";
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

export type CallPicture = {
  /** The call's tab, as the tracker read it (our own view already blacked out). */
  tab: HTMLVideoElement | HTMLCanvasElement;
  region: Box;
  /** Fixed end, joint, moving end, in the tab's pixels; null when hidden. */
  points: readonly Pt[] | null;
  value: number | null;
};

function line(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, width: number, colour: string) {
  ctx.lineWidth = width;
  ctx.strokeStyle = colour;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number) {
  ctx.font = `800 ${size}px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = size / 5;
  ctx.strokeStyle = OUTLINE;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, x, y);
}

/** The patient's part of the call, with the lines, into `at` on the canvas. */
export function drawPicture(ctx: CanvasRenderingContext2D, at: Box, { tab, region, points, value }: CallPicture) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(at.x, at.y, at.width, at.height);
  ctx.clip();
  ctx.drawImage(tab, region.x, region.y, region.width, region.height, at.x, at.y, at.width, at.height);
  if (points && points.length === 3) {
    const scale = at.width / region.width;
    const [fixed, joint, moving] = points.map((p) => ({ x: at.x + (p.x - region.x) * scale, y: at.y + (p.y - region.y) * scale }));
    const w = Math.max(4, at.width / 130);
    ctx.lineCap = "round";
    // The thigh carried on past the knee: where a straight leg would be.
    const reach = Math.hypot(moving.x - joint.x, moving.y - joint.y) * 0.7;
    const along = Math.atan2(joint.y - fixed.y, joint.x - fixed.x);
    const out = Math.atan2(moving.y - joint.y, moving.x - joint.x);
    ctx.setLineDash([w * 2, w * 2.5]);
    line(ctx, joint, { x: joint.x + Math.cos(along) * reach, y: joint.y + Math.sin(along) * reach }, w * 0.8, "#ffffff");
    ctx.setLineDash([]);
    for (const [a, b] of [[fixed, joint], [joint, moving]] as const) {
      line(ctx, a, b, w * 1.9, OUTLINE);
      line(ctx, a, b, w, LIMB);
    }
    let turn = out - along;
    while (turn > Math.PI) turn -= 2 * Math.PI;
    while (turn < -Math.PI) turn += 2 * Math.PI;
    ctx.lineWidth = w;
    ctx.strokeStyle = "#fbbf24";
    ctx.beginPath();
    ctx.arc(joint.x, joint.y, reach * 0.45, along, out, turn < 0);
    ctx.stroke();
    for (const p of [fixed, joint, moving]) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, w * 1.4, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineWidth = w * 0.6;
      ctx.strokeStyle = OUTLINE;
      ctx.stroke();
    }
    if (value !== null) {
      const size = Math.max(22, at.width / 16);
      const half = along + turn / 2;
      const away = Math.max(reach * 0.45 + size, size * 1.6);
      const keep = (v: number, lo: number, hi: number) => Math.max(lo + size, Math.min(v, hi - size));
      label(
        ctx,
        `${value}°`,
        keep(joint.x + Math.cos(half) * away, at.x, at.x + at.width),
        keep(joint.y + Math.sin(half) * away, at.y, at.y + at.height),
        size
      );
    }
  }
  ctx.restore();
}

export const PATIENT_VIEW = { width: 1280, height: 800 };

/** Where the picture sits in the patient view: above the band of words. */
export function patientPicture(): Box {
  const edge = Math.round(PATIENT_VIEW.width * VIEW_FRAME_SHARE);
  const width = PATIENT_VIEW.width - edge * 2;
  return { x: edge, y: edge, width, height: width / PICTURE_ASPECT };
}

/**
 * The whole patient view: their picture with the lines, the number, and one
 * line of what to do. Nothing else of the check is ever drawn here, because
 * this is what the physiotherapist presents. Canvas rather than page, so it
 * can live in a bare window of its own. The coloured frame is how our own
 * view is known when the call shows it back (callMeasure.ts findOwnView).
 */
export function drawPatientView(ctx: CanvasRenderingContext2D, input: { picture: CallPicture | null; instruction: string; value: number | null; status: string }) {
  const { width, height } = PATIENT_VIEW;
  const at = patientPicture();
  ctx.fillStyle = LIMB;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = OUTLINE;
  ctx.fillRect(at.x, at.y, at.width, height - at.y * 2);
  if (input.picture) drawPicture(ctx, at, input.picture);
  else {
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 44px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(input.status, width / 2, at.y + at.height / 2, at.width - 80);
  }
  const top = at.y + at.height;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  let x = at.x + 36;
  if (input.value !== null) {
    ctx.font = `800 92px ${FONT}`;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(`${input.value}°`, x, top + 68);
    x += 230;
  }
  const room = at.x + at.width - 36 - x;
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 36px ${FONT}`;
  ctx.fillText(input.instruction, x, top + 44, room);
  if (input.picture) {
    ctx.fillStyle = LIMB;
    ctx.font = `700 34px ${FONT}`;
    ctx.fillText(input.status, x, top + 92, room);
  }
}
