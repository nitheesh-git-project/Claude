// How much room a stats card is worth, decided from what it holds: a figure
// with a chart stands open, a card with one small thing to say is one line
// that opens, a card with nothing to say is one sentence. And the tidying
// every widget passes through first, so a zero is never a coloured box, an
// empty chart or a row of noughts.
//
// Dependency-free, like the builders it reads (docs/rules/ops-security.md).

import { BENTO_HOME, BENTO_KPI_WIDGETS, bentoFillRows, bentoTabletSpans, type BentoSpan, type BentoWidgetId } from "./statsBento";
import type { BentoBlock, BentoTone, BentoWidgetData } from "./statsBentoBlocks";

// ---------------------------------------------------------------- tidying

/** "0", "₹0", "0%", "₹0 · 0", "-": every number in it is nought. Words without a number ("None needed") are not a zero. */
export function isZeroText(text: string): boolean {
  if (/^\s*[-–—]\s*$/.test(text)) return true;
  const numbers = text.match(/\d[\d,.]*/g);
  return !!numbers && numbers.every((n) => Number(n.replace(/,/g, "").replace(/\.$/, "")) === 0);
}

/**
 * A widget's blocks without the noughts: a tile row, bar, chart or list whose
 * every figure is zero goes, a zero among others loses its colour, and a
 * legend drops its empty parts. A headline zero stays: it is the answer.
 */
export function tidyBlocks(blocks: BentoBlock[]): BentoBlock[] {
  const out: BentoBlock[] = [];
  for (const b of blocks) {
    switch (b.k) {
      case "tiles":
        if (!b.items.every((i) => isZeroText(i.value))) out.push({ ...b, items: b.items.map((i) => (isZeroText(i.value) ? { ...i, tone: undefined } : i)) });
        break;
      case "stages":
        if (!b.items.every((i) => isZeroText(i.value))) out.push({ ...b, items: b.items.map((i) => (isZeroText(i.value) ? { ...i, tone: undefined, note: undefined } : i)) });
        break;
      case "chips": {
        const items = b.items.filter((i) => !isZeroText(i.text));
        if (items.length) out.push({ ...b, items });
        break;
      }
      case "stack": {
        const parts = b.parts.filter((p) => p.weight > 0);
        if (parts.length) out.push({ ...b, parts });
        break;
      }
      case "meters":
      case "rows":
        if (!b.items.every((i) => isZeroText(i.value))) out.push(b);
        break;
      case "bars":
        if (b.values.some((v) => v !== 0)) out.push(b);
        break;
      case "bubbles":
        if (!b.items.every((i) => isZeroText(i.value))) out.push({ ...b, items: b.items.map((i) => (isZeroText(i.value) ? { ...i, tone: "slate" as const } : i)) });
        break;
      case "donut": {
        const items = b.items.filter((i) => i.value > 0);
        if (items.length) out.push({ ...b, items });
        break;
      }
      case "line":
        if ([...b.now.values, ...(b.before?.values ?? [])].some((v) => v !== null && v !== 0)) out.push(b);
        break;
      case "heat":
        if (b.rows.some((r) => r.cells.some((x) => x.text !== "" && !isZeroText(x.text)))) out.push(b);
        break;
      case "groups": {
        const items = b.items.map((g) => ({ ...g, blocks: tidyBlocks(g.blocks) })).filter((g) => g.blocks.length > 0);
        if (items.length) out.push({ ...b, items });
        break;
      }
      default:
        out.push(b);
    }
  }
  return out;
}

/** The same for a whole widget. A view left with nothing says so in words. */
export function tidyWidget(w: BentoWidgetData): BentoWidgetData {
  return {
    ...w,
    panes: w.panes.map((p) => {
      const blocks = tidyBlocks(p.blocks);
      return { ...p, blocks: blocks.length ? blocks : [{ k: "note" as const, text: "Nothing to show for this time." }] };
    }),
  };
}

// ---------------------------------------------------------------- one line for a card

export type CardSummary = {
  text: string;
  /** Something in it waits for a person (amber) or is urgent (rose). */
  tone?: "amber" | "rose";
};

const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/** "1 new", "₹4,000 therapists" reads badly, so money goes after its name: "Therapists ₹4,000". */
const counted = (i: { label: string; value: string }) => (/^\d/.test(i.value) ? `${i.value} ${lowerFirst(i.label)}` : `${i.label} ${i.value}`);

/** Up to two of a block's figures that are not nought, the ones needing somebody first. */
function topTwo(items: { label: string; value: string; tone?: BentoTone }[]): string {
  const rank = (t?: BentoTone) => (t === "rose" ? 0 : t === "amber" ? 1 : 2);
  return items
    .filter((i) => !isZeroText(i.value))
    .map((i, at) => ({ i, at }))
    .sort((x, y) => rank(x.i.tone) - rank(y.i.tone) || x.at - y.at)
    .slice(0, 2)
    .map(({ i }) => counted(i))
    .join(" · ");
}

function blockSummary(b: BentoBlock, subtitle: string | undefined): string {
  switch (b.k) {
    case "big":
      // "₹4,000 · 1 patient", but "5 sold".
      return [b.value, b.label].filter(Boolean).join(/^\d/.test(b.label ?? "") ? " · " : " ") + (b.chips ?? []).filter((c) => c.tone === "rose" || c.tone === "amber").map((c) => ` · ${c.text}`).join("");
    case "tiles":
    case "stages":
    case "bubbles":
      return topTwo(b.items);
    case "stack":
      return topTwo(b.parts.map((p) => ({ label: p.label, value: p.value })));
    case "rows":
    case "meters":
      return b.items.length ? `${b.items[0].label}: ${b.items[0].value}` : "";
    case "donut":
      return `${b.center} ${b.sub}`;
    case "chips":
      return b.items.slice(0, 2).map((c) => c.text).join(" · ");
    case "list":
      return subtitle ?? b.items[0]?.title ?? "";
    case "note":
    case "label":
    case "empty":
      return b.text;
    default:
      return subtitle ?? "";
  }
}

function blockTones(b: BentoBlock): (BentoTone | undefined)[] {
  switch (b.k) {
    case "big":
      return (b.chips ?? []).map((c) => c.tone);
    case "tiles":
    case "stages":
    case "bubbles":
      return b.items.filter((i) => !isZeroText(i.value)).map((i) => i.tone);
    case "chips":
      return b.items.map((c) => c.tone);
    case "list":
      return b.items.map((i) => i.chip?.tone);
    case "rows":
      return b.items.flatMap((i) => [i.tone, i.chip?.tone]);
    default:
      return [];
  }
}

/** What a closed card says in its one line, and whether it needs somebody. */
export function widgetSummary(w: BentoWidgetData): CardSummary {
  const pane = w.panes[0];
  const subtitle = pane.subtitle ?? w.subtitle;
  const tones = pane.blocks.flatMap(blockTones);
  const tone = tones.includes("rose") ? "rose" : tones.includes("amber") ? "amber" : undefined;
  // A headline nought beside the sentence that explains it: the sentence.
  const words = pane.blocks.find((b) => b.k === "note" || b.k === "empty");
  const said = isQuietWidget(w) && words ? blockSummary(words, subtitle) : pane.blocks.map((b) => blockSummary(b, subtitle)).find(Boolean) ?? "";
  return { text: w.brief ?? (said || subtitle || "Open to see it"), ...(tone ? { tone } : {}) };
}

// ---------------------------------------------------------------- open, a line that opens, or a line

/** Whether a widget has nothing but words to show ("Nobody is waiting"), a headline nought included. One that could not be read is not quiet: that has to be seen. */
export function isQuietWidget(w: BentoWidgetData): boolean {
  const word = (b: BentoBlock) => b.k === "note" || b.k === "label" || (b.k === "empty" && b.tone !== "error");
  const nought = (b: BentoBlock) => b.k === "big" && isZeroText(b.value) && !b.chips?.length && !b.spark?.values.some((v) => v !== 0);
  return !w.keepOpen && w.panes.every((p) => p.blocks.some(word) && p.blocks.every((b) => word(b) || nought(b)));
}

/** Roughly how tall a view stands, in pixels: only used to tell a small card from a full one. */
/** A chart's height in a card, and what stands around it: its reading, its key, its facts and its list. */
const CARD_CHART = 170;
const CHART_WORDS = 170;

export function blocksHeight(blocks: BentoBlock[]): number {
  const one = (b: BentoBlock): number => {
    switch (b.k) {
      case "big":
        return b.size === "hero" ? 70 : 40;
      case "tiles":
      case "stages":
        return 66;
      case "stack":
        return 44;
      case "rows":
        return b.items.length * 34;
      case "meters":
        return b.items.length * 36;
      case "list":
        return b.items.length * 54;
      case "chips":
        return 28;
      case "note":
      case "label":
        return 20;
      case "empty":
        return 48;
      case "bars":
        return (b.height ?? CARD_CHART) + CHART_WORDS;
      case "bubbles":
      case "donut":
        return 150;
      case "quote":
        return 90;
      case "line":
        return (b.height ?? CARD_CHART) + CHART_WORDS;
      case "heat":
        return 40 + b.rows.length * 36;
      case "table":
        return 40 + b.rows.length * 37;
      default:
        return 200;
    }
  };
  return blocks.reduce((s, b) => s + one(b), 0) + Math.max(0, blocks.length - 1) * 14;
}

/** A card shorter than this beside full ones is mostly empty box. */
const SMALL_CARD = 172;
/** A card this much shorter than its row leaves a hole a person notices. */
const HOLE = 130;

// Home's own cards and the headline figures keep their place: they are what
// the page is opened for.
const STAYS_OPEN: ReadonlySet<BentoWidgetId> = new Set<BentoWidgetId>([...BENTO_HOME.map((w) => w.id), ...BENTO_KPI_WIDGETS, "anSales", "anBreakdown", "anVisits", "anFunnel"]);

const unreadable = (w: BentoWidgetData) => w.panes.some((p) => p.blocks.some((b) => b.k === "empty" && b.tone === "error"));

export type CardShape = "full" | "fold" | "line";

/** "line": one sentence. "fold": one line that opens. "full": the card as built. */
export function cardShape(w: BentoWidgetData): CardShape {
  if (unreadable(w)) return "full";
  if (isQuietWidget(w)) return "line";
  if (STAYS_OPEN.has(w.id) || w.keepOpen) return "full";
  return blocksHeight(w.panes[0].blocks) <= SMALL_CARD ? "fold" : "full";
}

// ---------------------------------------------------------------- the page's rows

export type PlacedCard = { id: BentoWidgetId; span: BentoSpan; tablet: 3 | 6; shape: CardShape };

/** Widths for n short cards, three to a row, with no hole at the end: 4 are two and two, 5 are three and two. */
export function shortCardSpans(n: number): BentoSpan[] {
  if (n === 1) return [12];
  const left = n % 3;
  const wide = left === 0 ? 0 : left === 1 ? 4 : 2;
  return Array.from({ length: n }, (_, i) => (i < n - wide ? 4 : 6) as BentoSpan);
}

type Tile = { id: BentoWidgetId; span: BentoSpan; shape: CardShape };

/** Tiles that already fill their rows, split into those rows. */
function rowsOf(tiles: readonly Tile[]): Tile[][] {
  const rows: Tile[][] = [];
  let used = 12;
  for (const t of tiles) {
    if (used >= 12) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1].push(t);
    used += t.span;
  }
  return rows;
}

/** A row without the cards much shorter than its tallest, which leave a hole; what stays takes their room. */
function closeHoles(row: Tile[], widgets: Record<BentoWidgetId, BentoWidgetData>): Tile[] {
  const height = (t: Tile) => blocksHeight(widgets[t.id].panes[0].blocks) + (widgets[t.id].panes.length > 1 ? 58 : 0);
  const tallest = Math.max(...row.map(height));
  const stays = row.filter((t) => tallest - height(t) <= HOLE || STAYS_OPEN.has(t.id) || unreadable(widgets[t.id]));
  return stays.length === row.length ? row : bentoFillRows(stays);
}

/**
 * A page's cards in the order and widths they are drawn: the full ones row by
 * row, then the short ones together -- those that need somebody first, then
 * the ones that open, then the plain sentences.
 */
export function placeCards(ids: readonly BentoWidgetId[], widgets: Record<BentoWidgetId, BentoWidgetData>, spanOf: (id: BentoWidgetId) => BentoSpan): PlacedCard[] {
  const shaped = ids.map((id) => ({ id, shape: cardShape(widgets[id]) }));
  // A page of nothing but closed lines would look broken: what little there is stands open.
  if (!shaped.some((x) => x.shape === "full")) for (const x of shaped) if (x.shape === "fold") x.shape = "full";
  const rows = rowsOf(bentoFillRows(shaped.filter((x) => x.shape === "full").map((x) => ({ ...x, span: spanOf(x.id) }))));
  // One much shorter than the card beside it closes too, and its row fills up again without it.
  const full = rows.flatMap((row) => closeHoles(row, widgets));
  const open = new Set(full.map((x) => x.id));
  for (const x of shaped) if (x.shape === "full" && !open.has(x.id)) x.shape = "fold";
  const tablet = bentoTabletSpans(full.map((x) => x.span));
  const rank = (x: { id: BentoWidgetId; shape: CardShape }) => {
    if (x.shape === "line") return 3;
    const tone = widgetSummary(widgets[x.id]).tone;
    return tone === "rose" ? 0 : tone === "amber" ? 1 : 2;
  };
  const short = shaped
    .filter((x) => x.shape !== "full")
    .map((x, at) => ({ x, at }))
    .sort((a, b) => rank(a.x) - rank(b.x) || a.at - b.at)
    .map(({ x }) => x);
  const spans = shortCardSpans(short.length);
  return [
    ...full.map((x, i) => ({ ...x, tablet: tablet[i] })),
    ...short.map((x, i) => ({ ...x, span: spans[i], tablet: (i === short.length - 1 && short.length % 2 === 1 ? 6 : 3) as 3 | 6 })),
  ];
}

/** How many full cards a phone opens a section on; the rest are one line each until tapped. */
export function phoneOpenCount(section: string): number {
  return section === "overview" ? 5 : section === "analytics" ? 6 : 3;
}
