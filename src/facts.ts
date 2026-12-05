/**
 * One source for each value an app shows in more than one place (clean-up pass, rule R1): "In charge", "Built on",
 * the one line, the picture and the "Needs a rebuild" flag. Each is worked out here, once, from the same digest-shaped
 * fields (src/model.ts cardOf), and the Home card, the Table row, the page's side column and the map all call these
 * functions. No view formats these values itself. Pure, for tests.
 */
import { ANSWER_KEYS, isNotChecked, nameOf, ownIds, type GraphPage } from "./graph";
import { statusText, unreadableText, type SubjectSummary } from "./model";
import type { Page } from "./page";
import { cutShort } from "./product";
import { resultNamesOf } from "./requests";

export type AnswerKey = (typeof ANSWER_KEYS)[number];

/** What the functions below read: a Home summary, or the same fields worked out from an open page (factsOfPage). */
export type FactsSource = Pick<SubjectSummary, "id" | "hasPage" | "oneLine" | "glance" | "graph" | "shot" | "logo"> & Partial<Pick<SubjectSummary, "unread" | "unreadable" | "status">>;

/** Graph pages other apps contribute: their id, name, links, contracts and things (names of what is built on). */
export type GraphNames = (Pick<GraphPage, "id" | "name" | "links" | "contracts"> & Partial<Pick<GraphPage, "things">>)[];

/* ---------- In charge ---------- */

/** "In charge": the short answer whole, else the first sentence cut at 60 characters; "" when not checked or absent. */
export function inChargeOf(s: Pick<FactsSource, "glance" | "graph">): string {
  const g = s.glance;
  if (!g?.controlled || s.graph?.controlUnknown || isNotChecked(g.controlled)) return "";
  return g.controlledShort?.trim() || cutShort(g.controlled);
}

/* ---------- Built on ---------- */

/** "Ethereum and IMD" → ["Ethereum", "IMD"]: names from the short built_on answer. */
export const namesOfShort = (short: string | undefined): string[] =>
  (short ?? "")
    .split(/\s*,\s*|\s+and\s+|\s*&\s*|\s*\+\s*/)
    .map((x) => x.trim())
    .filter((x, i, a) => x && a.indexOf(x) === i);

/** The names of what the subject or its contracts point at with built_on, from the graph links. */
export function builtOnLinkNames(me: Pick<GraphPage, "id" | "links" | "contracts" | "things">, graph: GraphNames = []): string[] {
  const own = ownIds(me);
  const out: string[] = [];
  for (const l of me.links) {
    if (l.type !== "built_on" || !own.has(l.from) || own.has(l.to)) continue;
    // The same name the map gives this dependency's box (src/graph.ts nameOf), whichever app points at it.
    const name = nameOf(l.to, me.things, graph.some((p) => p.id === me.id) ? graph : [...graph, { ...me, name: me.id }]);
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

/** "Built on": the names the page's links give, else the names in its short built_on answer; [] when not known. */
export function builtOnOf(s: Pick<FactsSource, "id" | "glance" | "graph">, graph: GraphNames = []): string[] {
  const linked = s.graph ? builtOnLinkNames({ id: s.id, links: s.graph.links, contracts: s.graph.contracts, things: s.graph.things }, graph) : [];
  return linked.length ? linked : namesOfShort(s.glance?.builtOnShort);
}

/** At most three names, then "+N". */
export const upToThree = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3}` : names.join(", "));

/* ---------- The one line ---------- */

/** A page's one line, or the words shown for a page that gives none. */
export const pageLine = (id: string, oneLine: string | undefined) => oneLine?.trim() || `Public sources and checks for ${id}.`;

/** The one line: a page's one_line, or for a subject with no page the words Home shows for it. */
export function lineOf(s: Pick<FactsSource, "id" | "hasPage" | "oneLine" | "unread" | "unreadable" | "status">): string {
  if (s.unread && !s.unreadable) return "Open its page to read the record.";
  if (s.hasPage) return pageLine(s.id, s.oneLine);
  if (s.unreadable) return unreadableText(s.unreadable);
  return s.status ? statusText(s.status) : "No page yet.";
}

/* ---------- The picture ---------- */

/** The screenshots a page lists whose slot the job declared as an output, in the page's order. */
export function declaredShots<T extends { slot: number }>(screenshots: T[] | undefined, kind: string | undefined): T[] {
  if (!screenshots?.length || kind === undefined) return [];
  const names = resultNamesOf(kind);
  return screenshots.filter((s) => names.includes(`shot-${s.slot}`));
}

/**
 * A screenshot is usable when it is a real capture: at least 640 pixels wide and wider than tall (1.2:1 or wider). A 1
 * by 1 placeholder, an icon, a square logo or a full-page capture is not.
 */
export const usableShot = (w: number, h: number) => w >= 640 && h > 0 && w / h >= 1.2;

/** The picture: every listed screenshot slot to try, in the page's order, and the logo shown without one. */
export interface Picture {
  slots: number[];
  logo: string | null;
}
export const pictureOf = (s: Pick<FactsSource, "shot" | "logo">): Picture => ({ slots: s.shot ? (s.shot.slots?.length ? s.shot.slots : [s.shot.slot]) : [], logo: s.logo ?? null });

/**
 * The picture's logo and its file hash: the newest pictures job's logo, else the page job's logo while the page names
 * an icon source (a job that found no icon writes a placeholder and leaves page.logo out). The Home summary (and so the
 * card and the Table row) and the page header both take it from here.
 */
export function pictureLogoOf(page: Pick<Page, "logo"> | null | undefined, latest: { logo?: string | null; logoHash?: string | null } | undefined, pics?: { logo?: string | null; logoHash?: string | null } | null): { url: string | null; hash: string | null } {
  if (pics?.logo) return { url: pics.logo, hash: pics.logoHash ?? null };
  if (page?.logo && latest?.logo) return { url: latest.logo, hash: latest.logoHash ?? null };
  return { url: null, hash: null };
}

/** A slot as read: its data URL (null for an empty slot or a failed read) and its size. */
export interface SlotRead {
  slot: number;
  url: string | null;
  width?: number;
  height?: number;
}
/** One slot as the views show it: its data URL when the read is a usable screenshot, else null. */
export const usableUrlOf = (r: SlotRead): string | null => firstUsable([r])?.url ?? null;

/** The slots a page's screenshot row shows: the usable ones in the page's order, at most three; a slot still being read (absent from urls) keeps its place. */
export const shownSlots = <T extends { slot: number }>(listed: T[], urls: Map<number, string | null>): T[] => listed.filter((s) => urls.get(s.slot) !== null).slice(0, 3);

/** The first usable screenshot among the reads, wherever it sits in the list; null when none is. */
export const firstUsable = (reads: SlotRead[]): SlotRead | null => reads.find((r) => !!r.url && usableShot(r.width ?? 0, r.height ?? 0)) ?? null;

/**
 * Reads the slots in order and stops at the first usable one: a page whose only usable screenshot is listed fourth
 * shows that one. A slot that fails to read is skipped.
 */
export async function readFirstUsable(slots: number[], read: (slot: number) => Promise<Omit<SlotRead, "slot">>): Promise<SlotRead | null> {
  for (const slot of slots) {
    try {
      const r = { slot, ...(await read(slot)) };
      if (firstUsable([r])) return r;
    } catch {
      /* the next slot */
    }
  }
  return null;
}

/* ---------- Needs a rebuild ---------- */

/** The three answers the current layout needs (In plain words, In charge, Built on). */
export const NEEDED_ANSWERS: readonly AnswerKey[] = ANSWER_KEYS;

/**
 * The answers a page gives, from its glance; [] for a page with no glance (no answers). null when it is not known: a
 * digest taken before glance.answered kept only the In charge and Built on text, which says nothing about
 * what_it_does. The digest store does not reuse such a digest (src/digest.ts), so the page is read again.
 */
export function answeredOf(g: FactsSource["glance"]): AnswerKey[] | null {
  if (!g) return [];
  return g.answered ?? null;
}

/**
 * "Needs a rebuild" has one meaning: the page lacks one of the three answers the current layout needs. A complete page
 * written with older instructions is not flagged (its About this page says "Built with older instructions"). While the
 * answers are not known, the page is not flagged (Home shows the filter as still checking until it is read).
 */
export function needsRebuildOf(s: Pick<FactsSource, "hasPage" | "glance">): boolean {
  if (!s.hasPage) return false;
  const have = answeredOf(s.glance);
  return have !== null && NEEDED_ANSWERS.some((k) => !have.includes(k));
}

/* ---------- All of them ---------- */

export interface AppFacts {
  inCharge: string;
  builtOn: string[];
  /** builtOn as shown: at most three names, then "+N"; "" when not known. */
  builtOnText: string;
  line: string;
  picture: Picture;
  needsRebuild: boolean;
}

/** Every shared value of one app, as the card, the Table row, the side column and the map show it. */
export function appFacts(s: FactsSource, graph: GraphNames = []): AppFacts {
  const builtOn = builtOnOf(s, graph);
  return { inCharge: inChargeOf(s), builtOn, builtOnText: upToThree(builtOn), line: lineOf(s), picture: pictureOf(s), needsRebuild: needsRebuildOf(s) };
}

/**
 * The same fields from an open page: the side column and the page header read them through cardOf, the function that
 * writes a digest's card fields, so a page and its card can never be worked out differently.
 */
export function factsSourceOfPage(id: string, page: Page, card: Pick<SubjectSummary, "glance" | "graph" | "shot">, logo: string | null): FactsSource {
  return { id, hasPage: true, oneLine: page.oneLine, logo, ...(card.glance ? { glance: card.glance } : {}), ...(card.graph ? { graph: card.graph } : {}), ...(card.shot ? { shot: card.shot } : {}) };
}
