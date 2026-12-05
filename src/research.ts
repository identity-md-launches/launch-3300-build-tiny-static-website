/**
 * Revision 47: one complete research run, and pictures as their own small job. Pure functions, so tests pin them.
 * - how_to_use, depends_on and history: the page parts the new rebuild instructions ask for (each left out when absent).
 * - repairPageJson: one repair of page JSON that fails to parse (markdown links inside strings become plain addresses).
 * - The pictures job: its objective, body and result file, and which pictures a page shows.
 */
import picturesTemplate from "../templates/pictures.txt?raw";
import { jobTag } from "./bodies";
import { parseScreenshots, type Screenshot } from "./page";

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
const ids = (v: unknown, known: Set<string>) => arr(v).map((x) => str(x, 64)).filter((x) => x && (!known.size || known.has(x)));

/* ---------- how_to_use, depends_on, history ---------- */

export interface Said {
  text: string;
  lines: string[];
}
export interface HowToUse {
  needs: Said[];
  /** At most six. */
  steps: Said[];
  costs: Said[];
}
export interface DependsOn extends Said {
  /** An id in things (or any id the page wrote). */
  id: string;
  /** Who can change it, in at most four words: "one wallet", "nobody". */
  who: string;
}
export interface HistoryEntry extends Said {
  date: string;
}

/** A list of {text, lines} entries; a plain string or a single object is read as one entry. */
function saidList(v: unknown, lineIds: Set<string>, max: number): Said[] {
  const list = typeof v === "string" ? [v] : Array.isArray(v) ? v : v && typeof v === "object" ? [v] : [];
  return list
    .map((x): Said => (typeof x === "string" ? { text: str(x, 300), lines: [] } : { text: str(obj(x).text ?? obj(x).step ?? obj(x).cost, 300), lines: ids(obj(x).lines, lineIds) }))
    .filter((s) => s.text)
    .slice(0, max);
}

/** page.how_to_use: needs, at most six steps, costs. Null when it gives none of them. */
export function parseHowToUse(v: unknown, lineIds: Set<string> = new Set()): HowToUse | null {
  const o = obj(v);
  const out = { needs: saidList(o.needs, lineIds, 6), steps: saidList(o.steps, lineIds, 6), costs: saidList(o.costs, lineIds, 6) };
  return out.needs.length || out.steps.length || out.costs.length ? out : null;
}

/** answers.who_controls_it.depends_on: id, who and one sentence each; at most eight. */
export function parseDependsOn(answers: unknown, lineIds: Set<string> = new Set()): DependsOn[] {
  return arr(obj(obj(answers).who_controls_it).depends_on)
    .map((x) => {
      const o = obj(x);
      return { id: str(o.id, 200), who: str(o.who, 60), text: str(o.text, 400), lines: ids(o.lines, lineIds) };
    })
    .filter((d) => d.id && (d.who || d.text))
    .slice(0, 8);
}

const DATE = /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/;
/** page.history: dated entries, newest first, at most eight. An entry without a readable date is left out. */
export function parseHistory(v: unknown, lineIds: Set<string> = new Set()): HistoryEntry[] {
  return arr(v)
    .map((x) => {
      const o = obj(x);
      return { date: str(o.date ?? o.at, 10), text: str(o.text, 400), lines: ids(o.lines, lineIds) };
    })
    .filter((h) => DATE.test(h.date) && h.text)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, 8);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-11-24" → "24 Nov 2026", "2026-11" → "Nov 2026", "2026" → "2026". */
export function historyDate(d: string): string {
  const [y, m, day] = d.split("-");
  const mon = m ? MONTHS[Number(m) - 1] : undefined;
  if (!mon) return y ?? d;
  return day ? `${Number(day)} ${mon} ${y}` : `${mon} ${y}`;
}

/** "Depends on: IMD Intake (one wallet)": the thing's name from things when known, else its id. */
export function dependsOnLabel(d: DependsOn, things: { id: string; name: string }[] = []): string {
  const name = things.find((t) => t.id.toLowerCase() === d.id.toLowerCase())?.name || d.id;
  return d.who ? `${name} (${d.who})` : name;
}

/* ---------- Page JSON repair ---------- */

/** What Activity says when a Deep write-up's page JSON still fails to parse after the one repair. */
export const PAGE_BROKEN = "the research came back but its page data is broken. nothing was shown.";

const ADDRESS = /0x[0-9a-fA-F]{40}/;
/** A markdown link: [label](url) or [label](url "title"). The title's quotes are what usually breaks the JSON. */
const MD_LINK = /\[([^\]\n]{0,300})\]\(\s*(<?)([^)\s>]{1,600})\2(?:\s+(?:\\?"[^"\n]{0,300}?\\?"|'[^'\n]{0,300}'))?\s*\)/g;

/** A markdown link's plain address: the 0x address in its label or target when there is one, else its target URL. */
export function plainAddressOf(label: string, url: string): string {
  return ADDRESS.exec(label)?.[0] ?? ADDRESS.exec(url)?.[0] ?? url;
}

/** The text with every markdown link turned into its plain address. */
export function repairPageJson(text: string): string {
  return text.replace(MD_LINK, (_m, label: string, _lt: string, url: string) => plainAddressOf(label, url));
}

/**
 * The page JSON as it parses: the text itself, or, when it fails, the text after one repair (repairPageJson). Throws
 * PAGE_BROKEN when the repaired text still fails.
 */
export function parsablePageJson(text: string): { text: string; value: unknown; repaired: boolean } {
  try {
    return { text, value: JSON.parse(text), repaired: false };
  } catch {
    const fixed = repairPageJson(text);
    try {
      return { text: fixed, value: JSON.parse(fixed), repaired: true };
    } catch {
      throw new Error(PAGE_BROKEN);
    }
  }
}

/* ---------- Pictures: their own small job ---------- */

export const PICTURES_TEMPLATE = picturesTemplate.trim();
/** The pictures job's objective: fixed text around the subject id. */
export const picturesObjective = (subject: string) => PICTURES_TEMPLATE.split("<SUBJECT>").join(subject);
/** The pictures result file, the logo and the four screenshot slots: the job's outputs, the result file first. */
export const PICTURES_OUTPUTS = [
  { name: "pictures", path: "artifacts/pictures.json", mediaType: "application/json" },
  { name: "logo", path: "artifacts/logo.png", mediaType: "image/png" },
  ...[1, 2, 3, 4].map((n) => ({ name: `shot-${n}`, path: `artifacts/shot-${n}.png`, mediaType: "image/png" })),
];
/** The existing single-job request (job.open), limited to pictures: tag kind "pictures", no instruction file. */
export function picturesBody(subject: string) {
  return { tag: jobTag("pictures", subject), skill: "research-report", outputs: PICTURES_OUTPUTS, objective: picturesObjective(subject) };
}
/** True when a pictures request's objective is exactly the one this site sends for its subject. */
export const isPicturesObjective = (objective: unknown, subject: string) => typeof objective === "string" && !!subject && !/\s/.test(subject) && objective === picturesObjective(subject);

export interface PicturesResult {
  screenshots: Screenshot[];
  logo: { file: string; sha256: string; url: string; fetchedAt: string } | null;
  notes: string;
}

/** artifacts/pictures.json: screenshots and logo, each with its file and sha256 (a screenshot without one is left out). */
export function parsePictures(text: string): PicturesResult {
  const j = obj(parsablePageJson(text).value);
  const screenshots = parseScreenshots(j.screenshots).filter((s) => !!s.sha256);
  const l = obj(j.logo);
  const file = str(l.file ?? l.path, 64);
  const sha256 = str(l.sha256, 80).toLowerCase();
  const logo = /^(?:artifacts\/)?logo\.png$/.test(file) && /^[0-9a-f]{64}$/.test(sha256) ? { file, sha256, url: str(l.url, 400), fetchedAt: str(l.fetched_at, 64) } : null;
  return { screenshots, logo, notes: str(j.notes, 1200) };
}

/** The minimal shape newestPictures reads. */
export interface PicturesRead {
  req: { kind: string; subject: string; blockNumber: bigint; logIndex?: number };
  state: string;
  pictures?: PicturesResult | null;
  notRead?: string | null;
}
/**
 * The pictures a page shows: the newest completed pictures job of the subject that gave a screenshot or a logo, whatever
 * research run wrote the text (a later research run never removes them). Undefined when there is none.
 */
export function newestPictures<T extends PicturesRead>(items: readonly T[] | null | undefined, subject: string): T | undefined {
  return (items ?? [])
    .filter((a) => a.req.kind === "pictures" && a.req.subject === subject && a.state === "completed" && !a.notRead && !!a.pictures && (a.pictures.screenshots.length > 0 || !!a.pictures.logo))
    .sort(chainOrder)
    .at(-1);
}

type Ordered = { req: { blockNumber: bigint; logIndex?: number } };
/** Chain order of two requests: block, then log index within the block. */
export const chainOrder = (a: Ordered, b: Ordered) =>
  a.req.blockNumber === b.req.blockNumber ? (a.req.logIndex ?? 0) - (b.req.logIndex ?? 0) : a.req.blockNumber < b.req.blockNumber ? -1 : 1;

/** The minimal shape the tray's pictures offer reads. */
export interface OfferRead extends PicturesRead {
  req: PicturesRead["req"] & { transactionHash: string };
  page?: unknown;
}
/**
 * The Deep result the tray offers "Add pictures" for: the newest completed Deep request of the subject sent from this
 * browser (by block and log order, whatever order the list is in), when no pictures job came after it and none is
 * running. Null when there is nothing to offer.
 */
export function picturesOfferOf<T extends OfferRead>(items: readonly T[] | null | undefined, subject: string, isDeep: (a: T) => boolean, mine: ReadonlySet<string>): T | null {
  const list = items ?? [];
  const deep = list
    .filter((a) => a.req.subject === subject && isDeep(a) && a.state === "completed" && !!a.page && mine.has(a.req.transactionHash.toLowerCase()))
    .sort(chainOrder)
    .at(-1);
  if (!deep) return null;
  if (list.some((a) => a.req.subject === subject && a.req.kind === "pictures" && a.state === "pending")) return null;
  const pics = newestPictures(list, subject);
  return !pics || chainOrder(pics, deep) < 0 ? deep : null;
}

/** Asks the app to open the pictures pay dialog for a subject (side column, card menu, tray). */
export const PICTURES_EVENT = "swarmpedia:add-pictures";
export function askPictures(subject: string) {
  window.dispatchEvent(new CustomEvent(PICTURES_EVENT, { detail: subject }));
}
