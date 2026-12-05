/**
 * The explorer's data (rebuild-d42da8567122.txt and since): answers (what it does, who controls it, what it is built
 * on), the five-question checklist, the things a page mentions and the links between them. Each part is present on a
 * Page only when the page file gives a valid one, so a page built before them parses exactly as it did.
 *
 * Ids are written the way anyone else would: eip155:<chain id>:<address in lower case> for something onchain, the
 * registrable domain for an app, eip155:<chain id> for a chain. The site's own subject ids ("uniswap.org",
 * "1:0x…") map onto the same scheme (graphIdOf). "Used by" is never read from a page: it is derived here from every
 * other page whose links point at a subject or one of its own things.
 */

export interface Answer {
  text: string;
  lines: string[];
  /** The same answer in at most six words (rebuild instructions, revision 42), such as "A 2-of-3 wallet". */
  short?: string;
}
export const ANSWER_KEYS = ["what_it_does", "who_controls_it", "built_on"] as const;
export type AnswerKey = (typeof ANSWER_KEYS)[number];
export type Answers = Partial<Record<AnswerKey, Answer>>;
export const ANSWER_TITLES: Record<AnswerKey, string> = { what_it_does: "What it does", who_controls_it: "Who controls it", built_on: "What it's built on" };

export interface CheckRow {
  q: string;
  a: string;
  lines: string[];
}
/** The five questions, in this order, exactly as the instructions give them. */
export const CHECK_QUESTIONS = [
  "Can someone change the rules?",
  "Can more tokens or NFTs be created?",
  "Can it be paused, or can funds be frozen?",
  "Who deployed it?",
  "Does it do what its own site says?",
] as const;
export const NOT_CHECKED = "Not checked yet.";
export const isNotChecked = (text: string | undefined | null) => !text || /^\s*not checked yet\.?\s*$/i.test(text);

export const THING_KINDS = ["app", "contract", "token", "wallet", "chain"] as const;
export type ThingKind = (typeof THING_KINDS)[number];
export interface Thing {
  id: string;
  kind: ThingKind;
  name: string;
  what: string;
}

export const LINK_TYPES = ["deployed_by", "owned_by", "can_change", "built_on", "paid_in", "token_of", "bridged_by"] as const;
export type LinkType = (typeof LINK_TYPES)[number];
export interface Link {
  from: string;
  type: LinkType;
  to: string;
  line: string;
}
/** A link type's words on the map's arrows and chips. */
export const LINK_WORDS: Record<LinkType, string> = {
  deployed_by: "deployed by",
  owned_by: "owned by",
  can_change: "can change",
  built_on: "built on",
  paid_in: "paid in",
  token_of: "token of",
  bridged_by: "bridged by",
};
/**
 * Link types the map puts on the left ("Who can change it"). Deploying an app is not power to change it (revision 45):
 * a deployed_by link is never a box on the map; the app's detail box lists it under "Deployed by" (DEPLOY_TYPES).
 * Every other type goes right.
 */
export const CONTROL_TYPES: readonly LinkType[] = ["can_change", "owned_by"];
export const DEPLOY_TYPES: readonly LinkType[] = ["deployed_by"];

/** The ids an app was deployed by, from its own links (the far end of each deployed_by from it or its own things). */
export function deployersOf(p: Pick<GraphPage, "id" | "links" | "contracts">): string[] {
  const own = ownIds(p);
  const out: string[] = [];
  for (const l of p.links) {
    if (!DEPLOY_TYPES.includes(l.type)) continue;
    const far = own.has(l.from) ? l.to : own.has(l.to) ? l.from : null;
    if (far && !own.has(far) && !out.includes(far)) out.push(far);
  }
  return out;
}

/** Whether a page links its app (or its own things) to anything with owned_by or can_change, shown or not. */
export function hasControlLink(p: Pick<GraphPage, "id" | "links" | "contracts">): boolean {
  const own = ownIds(p);
  return p.links.some((l) => CONTROL_TYPES.includes(l.type) && own.has(l.from) && !own.has(l.to));
}

/** Connections on a project page: one row per group, in this order, then Used by (derived). */
export const CONNECTION_ROWS: { title: string; types: LinkType[] }[] = [
  { title: "Built on", types: ["built_on"] },
  { title: "Its tokens", types: ["token_of"] },
  { title: "Can change it", types: ["can_change", "owned_by"] },
  { title: "Paid in", types: ["paid_in"] },
  { title: "Deployed by", types: ["deployed_by"] },
  { title: "Bridged by", types: ["bridged_by"] },
];

/* ---------- Ids ---------- */

const ADDR = /^0x[0-9a-f]{40}$/;
const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;

/** An id as the instructions write it, in lower case; null when it is none of the three shapes. */
export function normalizeId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().toLowerCase();
  const onchain = /^eip155:(\d{1,12}):(0x[0-9a-f]{40})$/.exec(v);
  if (onchain) return `eip155:${Number(onchain[1])}:${onchain[2]}`;
  const chain = /^eip155:(\d{1,12})$/.exec(v);
  if (chain) return `eip155:${Number(chain[1])}`;
  // The site's own chain:address subject form ("1:0x…") is the same thing.
  const short = /^(\d{1,12}):(0x[0-9a-f]{40})$/.exec(v);
  if (short) return `eip155:${Number(short[1])}:${short[2]}`;
  const host = v.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
  return DOMAIN.test(host) ? host : null;
}

/** A site subject id ("uniswap.org", "1:0xabc…") in the graph's scheme. */
export const graphIdOf = (subjectId: string) => normalizeId(subjectId) ?? subjectId.toLowerCase();

/** A contract a page lists, as a graph id; null without a numeric chain id. */
export const contractId = (address: string, chainId: number | null | undefined) =>
  chainId !== null && chainId !== undefined && ADDR.test(address.toLowerCase()) ? `eip155:${chainId}:${address.toLowerCase()}` : null;

/** "0x1234…abcd" for an onchain id, the id itself otherwise. */
export function shortId(id: string): string {
  const m = /^eip155:(\d+):(0x[0-9a-f]{40})$/.exec(id);
  return m ? `${m[2]!.slice(0, 6)}…${m[2]!.slice(-4)}` : id;
}

/* ---------- Parsing ---------- */

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
const ids = (v: unknown, known: Set<string>) => [...new Set(arr(v).filter((x): x is string => typeof x === "string").map((x) => x.trim()))].filter((x) => known.has(x));

/** page.answers: each key with text; lines the page does not have are left out. Null when no key has text. */
export function parseAnswers(v: unknown, lineIds: Set<string>): Answers | null {
  const o = obj(v);
  const out: Answers = {};
  for (const k of ANSWER_KEYS) {
    const a = obj(o[k]);
    const text = str(a.text, 600);
    if (!text) continue;
    const short = str(a.short, 80);
    out[k] = isNotChecked(text) ? { text: NOT_CHECKED, lines: [] } : { text, lines: ids(a.lines, lineIds), ...(short && !isNotChecked(short) ? { short } : {}) };
  }
  return Object.keys(out).length ? out : null;
}

const qKey = (q: string) => q.toLowerCase().replace(/[^a-z]/g, "");

/**
 * page.checklist: always the five questions in their order, matched by wording; a question the page leaves out or
 * answers with nothing is "Not checked yet.". Null when the page gives no checklist at all.
 */
export function parseChecklist(v: unknown, lineIds: Set<string>): CheckRow[] | null {
  const given = arr(v).map(obj);
  if (!given.length) return null;
  const byQ = new Map(given.map((r) => [qKey(str(r.q, 200)), r] as const));
  return CHECK_QUESTIONS.map((q, i) => {
    const r = byQ.get(qKey(q)) ?? (given.length === 5 ? given[i] : undefined) ?? {};
    const a = str(r.a, 600);
    return isNotChecked(a) ? { q, a: NOT_CHECKED, lines: [] } : { q, a, lines: ids(r.lines, lineIds) };
  });
}

/** page.things: valid ids and kinds only, each id once (the first wins). At most 80. */
export function parseThings(v: unknown): Thing[] {
  const seen = new Set<string>();
  const out: Thing[] = [];
  for (const raw of arr(v)) {
    const o = obj(raw);
    const id = normalizeId(o.id);
    const kind = str(o.kind, 20).toLowerCase() as ThingKind;
    if (!id || seen.has(id) || !THING_KINDS.includes(kind)) continue;
    seen.add(id);
    out.push({ id, kind, name: str(o.name, 80) || shortId(id), what: str(o.what, 300) });
    if (out.length >= 80) break;
  }
  return out;
}

/**
 * page.links: a known type, both ends in things or the subject itself, exactly one line the page has. A used-by link
 * is never read (the site derives it). Each link once. At most 120.
 */
export function parseLinks(v: unknown, things: Thing[], subjectId: string, lineIds: Set<string>): Link[] {
  const self = graphIdOf(subjectId);
  const known = new Set([self, ...things.map((t) => t.id)]);
  const seen = new Set<string>();
  const out: Link[] = [];
  for (const raw of arr(v)) {
    const o = obj(raw);
    const type = str(o.type, 20).toLowerCase() as LinkType;
    const from = normalizeId(o.from);
    const to = normalizeId(o.to);
    const line = typeof o.line === "string" ? o.line.trim() : Array.isArray(o.line) && o.line.length === 1 && typeof o.line[0] === "string" ? o.line[0].trim() : "";
    if (!LINK_TYPES.includes(type) || !from || !to || from === to || !known.has(from) || !known.has(to) || !lineIds.has(line)) continue;
    const key = `${from}|${type}|${to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ from, type, to, line });
    if (out.length >= 120) break;
  }
  return out;
}

/* ---------- Derived: own things, pages, used by ---------- */

/** What one page contributes to the explorer: enough to draw it on the map and derive Used by. */
export interface GraphPage {
  /** The site's subject id. */
  id: string;
  name: string;
  things: Thing[];
  links: Link[];
  /** The page's contracts as graph ids. */
  contracts: string[];
  /** who_controls_it is missing or "Not checked yet.". */
  controlUnknown: boolean;
  /** The page's one_line, shown as the app's description in the map's side panel. */
  what?: string;
}

/**
 * The ids that are this page's own: its subject, its listed contracts, and every thing a token_of link ties to it.
 * A link pointing at one of these points at the subject.
 */
export function ownIds(p: Pick<GraphPage, "id" | "links" | "contracts">): Set<string> {
  const self = graphIdOf(p.id);
  const own = new Set([self, ...p.contracts]);
  for (const l of p.links) {
    if (l.type !== "token_of") continue;
    if (l.to === self) own.add(l.from);
    if (l.from === self) own.add(l.to);
  }
  return own;
}

/** The page that a graph id is (its subject or one of its own things), if any. */
export function pageOfId(id: string, pages: GraphPage[]): GraphPage | undefined {
  return pages.find((p) => graphIdOf(p.id) === id) ?? pages.find((p) => ownIds(p).has(id));
}

/** Every other page whose links point at this subject or one of its own things. */
export function usedBy(subjectId: string, pages: GraphPage[], types?: readonly LinkType[]): GraphPage[] {
  const me = pages.find((p) => p.id === subjectId);
  const own = me ? ownIds(me) : new Set([graphIdOf(subjectId)]);
  return pages.filter((p) => p.id !== subjectId && p.links.some((l) => (!types || types.includes(l.type)) && l.from !== l.to && own.has(l.to) && (l.from === graphIdOf(p.id) || ownIds(p).has(l.from))));
}

/** Home's Used by number: the other pages with a built_on link to this subject or one of its own things. */
export const buildsOn = (subjectId: string, pages: GraphPage[]): GraphPage[] => usedBy(subjectId, pages, ["built_on"]);

/** One Used by entry: the other page, and the line of its own that ties it to this subject (its first such link). */
export interface UsedByEntry {
  page: GraphPage;
  line: string;
  type: LinkType;
}
/** usedBy with the evidence: for each other page, the line of its link that points at this subject or its things. */
export function usedByLinks(subjectId: string, pages: GraphPage[]): UsedByEntry[] {
  const me = pages.find((p) => p.id === subjectId);
  const own = me ? ownIds(me) : new Set([graphIdOf(subjectId)]);
  const out: UsedByEntry[] = [];
  for (const p of pages) {
    if (p.id === subjectId) continue;
    const pOwn = ownIds(p);
    const l = p.links.find((x) => x.from !== x.to && own.has(x.to) && (x.from === graphIdOf(p.id) || pOwn.has(x.from)));
    if (l) out.push({ page: p, line: l.line, type: l.type });
  }
  return out;
}

/** The description of a graph id: the page's own one_line when it is a subject, else what a page says of the thing. */
export function whatOf(id: string, pages: GraphPage[], subject?: string): string {
  const page = subject ? pages.find((p) => p.id === subject) : undefined;
  if (page?.what) return page.what;
  return pages.flatMap((p) => p.things).find((t) => t.id === id && t.what)?.what ?? "";
}

/** The pages whose links point at this thing id. */
export function pagesPointingAt(id: string, pages: GraphPage[]): GraphPage[] {
  return pages.filter((p) => p.links.some((l) => l.to === id));
}

/** The name to show for an id: the page's thing, another page's thing, the page it is, else the short id. */
export function nameOf(id: string, own: Thing[], pages: NamePage[]): string {
  // One name per id, whichever app asks (clean-up pass, R1): the card, the Table row, the side column (appFacts, through
  // builtOnLinkNames) and the map's box all read it here. The order of `pages` never changes the answer.
  const subject = pages.find((p) => graphIdOf(p.id) === id);
  if (subject) return subject.name;
  const byId = [...pages].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const owners = byId.filter((p) => ownIds(p).has(id));
  const thingName = (list: NamePage[]) => list.map((p) => (p.things ?? []).find((t) => t.id === id)?.name).find((n) => !!n);
  return thingName(owners) ?? thingName(byId) ?? own.find((t) => t.id === id)?.name ?? owners[0]?.name ?? shortId(id);
}

/** What nameOf reads of a page: its id, name, links, contracts and, when known, its things. */
export type NamePage = Pick<GraphPage, "id" | "name" | "links" | "contracts"> & Partial<Pick<GraphPage, "things">>;

/** Connections rows with links, in order: each entry the far end of a link from this subject or its own things. */
export function connectionRows(p: GraphPage, pages: GraphPage[]): { title: string; entries: { id: string; name: string; type: LinkType; line: string; page?: GraphPage }[] }[] {
  const own = ownIds(p);
  return CONNECTION_ROWS.map((row) => {
    const entries: { id: string; name: string; type: LinkType; line: string; page?: GraphPage }[] = [];
    const seen = new Set<string>();
    for (const l of p.links) {
      if (!row.types.includes(l.type)) continue;
      // token_of points from the token to the subject: the token is the entry.
      const far = l.type === "token_of" ? (own.has(l.to) ? l.from : l.to) : own.has(l.from) ? l.to : l.from;
      if (seen.has(far + l.type)) continue;
      seen.add(far + l.type);
      const page = pageOfId(far, pages.filter((x) => x.id !== p.id));
      entries.push({ id: far, name: nameOf(far, p.things, pages), type: l.type, line: l.line, ...(page ? { page } : {}) });
    }
    return { title: row.title, entries };
  }).filter((r) => r.entries.length > 0);
}

/* ---------- Map layout ---------- */

export interface MapBox {
  key: string;
  /** Graph id; "" for a "Nobody" or "not checked yet" placeholder. */
  id: string;
  col: 0 | 1 | 2;
  name: string;
  kind: ThingKind | "subject" | "unknown" | "nobody";
  x: number;
  y: number;
  /** The site subject this box is, when it is one. */
  subject?: string;
}
export interface MapEdge {
  from: string;
  to: string;
  type: LinkType | "unknown";
  label: string;
  /** The SVG path: from a port on the app's box, through the label's own lane, to a port on the far box. */
  d: string;
  /** The label's box (centre x, centre y, width, height), clear of every other label; width 0 when unlabelled. */
  lx: number;
  ly: number;
  lw: number;
  lh: number;
}
export interface MapLayout {
  boxes: MapBox[];
  edges: MapEdge[];
  width: number;
  height: number;
  boxW: number;
  boxH: number;
}

export const MAP_BOX_W = 200;
export const MAP_BOX_H = 44;
const GAP_Y = 14;
const COL_GAP = 160;
/** A label's height and the gap kept between two labels in one gutter. */
export const MAP_LABEL_H = 16;
const LABEL_GAP = 4;
/** A label's width: about 6.4 px a character at the map's 11 px label size, plus padding. */
export const labelWidth = (text: string) => Math.ceil(text.length * 6.4) + 10;
const PAD = 16;

/**
 * Three columns: things a subject points at with can_change or owned_by on the left; every subject with links in the
 * middle; the rest on the right, except deployed_by, which is never a box (the app's detail box says "Deployed by").
 * A thing several subjects point at is one box. Positions are computed (no physics): middle boxes in name order; side
 * boxes ordered by the mean row of the subjects pointing at them. A subject with no owned_by or can_change link at all
 * (counted from its links, not from the types switched on, so hiding a type never makes one up) gets one quiet
 * "Nobody" box on the left (item 13), also when its page has not checked who controls it.
 */
export function layoutMap(pages: GraphPage[], on: Set<LinkType>): MapLayout {
  const subjects = pages.filter((p) => p.links.length > 0).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const boxes: MapBox[] = [];
  type Raw = { from: string; to: string; type: LinkType | "unknown"; label: string };
  const raw: Raw[] = [];
  subjects.forEach((p, i) => {
    boxes.push({ key: `s:${p.id}`, id: graphIdOf(p.id), col: 1, name: p.name, kind: "subject", x: 0, y: i, subject: p.id });
  });
  const side = new Map<string, { box: MapBox; rows: number[] }>();
  const sideBox = (key: string, id: string, col: 0 | 2, p: GraphPage, row: number, kind?: ThingKind) => {
    const cur = side.get(key);
    if (cur) {
      if (!cur.rows.includes(row)) cur.rows.push(row);
      return;
    }
    side.set(key, { box: { key, id, col, name: nameOf(id, p.things, pages), kind: kind ?? p.things.find((t) => t.id === id)?.kind ?? "app", x: 0, y: 0 }, rows: [row] });
  };
  const addEdge = (e: Raw) => {
    if (!raw.some((x) => x.from === e.from && x.to === e.to && x.type === e.type)) raw.push(e);
  };
  subjects.forEach((p, row) => {
    const self = graphIdOf(p.id);
    const own = ownIds(p);
    // The app's tokens: the far end of each token_of link. They are the app's own, but still boxes of their own on
    // the right, so "token of" and "paid in" have somewhere to point.
    const tokens = new Set<string>();
    for (const l of p.links) {
      if (l.type !== "token_of") continue;
      const tok = own.has(l.to) && l.from !== self ? l.from : l.to !== self ? l.to : null;
      if (tok && tok !== self) tokens.add(tok);
    }
    for (const l of p.links) {
      if (!on.has(l.type) || DEPLOY_TYPES.includes(l.type)) continue;
      let to: string;
      if (l.type === "token_of") {
        to = own.has(l.to) && l.from !== self ? l.from : l.to;
        if (to === self) continue;
      } else {
        if (!own.has(l.from) || (own.has(l.to) && !tokens.has(l.to))) continue;
        to = l.to;
      }
      const col: 0 | 2 = CONTROL_TYPES.includes(l.type) ? 0 : 2;
      const target = l.type === "token_of" ? undefined : pageOfId(to, subjects.filter((x) => x.id !== p.id));
      const key = target ? `s:${target.id}` : `${col}:${to}`;
      // Another subject already in the middle column: the arrow runs to its box.
      if (!target) sideBox(key, to, col, p, row, tokens.has(to) ? (p.things.find((t) => t.id === to)?.kind ?? "token") : undefined);
      addEdge({ from: `s:${p.id}`, to: key, type: l.type, label: LINK_WORDS[l.type] });
    }
    if (!hasControlLink(p)) {
      const key = `u:${p.id}`;
      // Item 13 (revision 46): no owned_by or can_change link is always one quiet "Nobody" box, whatever the page's
      // answer to who controls it says and whichever link filter is on.
      side.set(key, { box: { key, id: "", col: 0, name: "Nobody", kind: "nobody", x: 0, y: 0 }, rows: [row] });
      addEdge({ from: `s:${p.id}`, to: key, type: "unknown", label: "" });
    }
  });
  const cols: MapBox[][] = [[], [], []];
  cols[1] = boxes.slice();
  const mean = (r: number[]) => r.reduce((a, b) => a + b, 0) / r.length;
  for (const c of [0, 2] as const) {
    cols[c] = [...side.values()]
      .filter((s) => s.box.col === c)
      .sort((a, b) => mean(a.rows) - mean(b.rows) || a.box.name.localeCompare(b.box.name) || a.box.key.localeCompare(b.box.key))
      .map((s) => s.box);
  }
  const place = (height: number) =>
    cols.forEach((list, c) => {
      const h = list.length * MAP_BOX_H + Math.max(0, list.length - 1) * GAP_Y;
      const top = PAD + (height - PAD * 2 - h) / 2;
      list.forEach((b, i) => {
        b.col = c as 0 | 1 | 2;
        b.x = PAD + c * (MAP_BOX_W + COL_GAP);
        b.y = Math.round(top + i * (MAP_BOX_H + GAP_Y));
      });
    });
  const rows = Math.max(1, ...cols.map((c) => c.length));
  let height = PAD * 2 + rows * MAP_BOX_H + (rows - 1) * GAP_Y;
  // The labels of one gutter are stacked with a gap between them; a map with many labels grows taller to fit them.
  const perGutter = [0, 0];
  for (const e of raw) if (e.label) perGutter[e.to.startsWith("0:") ? 0 : 1]!++;
  height = Math.max(height, PAD * 2 + Math.max(...perGutter) * (MAP_LABEL_H + LABEL_GAP));
  place(height);
  const byKey = new Map(cols.flat().map((b) => [b.key, b] as const));
  const edges = routeEdges(raw, byKey, height);
  return { boxes: cols.flat(), edges, width: PAD * 2 + 3 * MAP_BOX_W + 2 * COL_GAP, height, boxW: MAP_BOX_W, boxH: MAP_BOX_H };
}

/**
 * Each arrow gets its own ports and its own label lane. Ports: the arrows leaving or entering one side of a box are
 * spread down that side in the order of the box at their other end, so two arrows between the same boxes never share
 * a path. Lanes: every label of a gutter sits at the gutter's centre, at the height between its two ports, pushed
 * down (then back up from the bottom) until it clears the label above it. The arrow runs through its label's lane as
 * a short straight run, so the label reads on its own arrow and the arrow stays traceable to both boxes.
 */
function routeEdges(raw: { from: string; to: string; type: LinkType | "unknown"; label: string }[], byKey: Map<string, MapBox>, height: number): MapEdge[] {
  type G = { e: (typeof raw)[number]; a: MapBox; b: MapBox; sideA: "l" | "r"; sideB: "l" | "r"; gutter: 0 | 1; y1: number; y2: number };
  const gs: G[] = [];
  for (const e of raw) {
    const a = byKey.get(e.from);
    const b = byKey.get(e.to);
    if (!a || !b) continue;
    const leftward = b.x < a.x;
    const same = b.x === a.x;
    gs.push({ e, a, b, sideA: leftward ? "l" : "r", sideB: leftward || same ? "r" : "l", gutter: leftward ? 0 : 1, y1: 0, y2: 0 });
  }
  // Ports: on each box side, the arrows in order of the other end's height, then by type.
  const ports = new Map<string, { g: G; end: "a" | "b" }[]>();
  for (const g of gs) {
    for (const end of ["a", "b"] as const) {
      const box = end === "a" ? g.a : g.b;
      const k = `${box.key}|${end === "a" ? g.sideA : g.sideB}`;
      ports.set(k, [...(ports.get(k) ?? []), { g, end }]);
    }
  }
  for (const list of ports.values()) {
    list.sort((p, q) => {
      const op = p.end === "a" ? p.g.b : p.g.a;
      const oq = q.end === "a" ? q.g.b : q.g.a;
      return op.y - oq.y || p.g.e.type.localeCompare(q.g.e.type) || p.g.e.to.localeCompare(q.g.e.to);
    });
    list.forEach((p, i) => {
      const box = p.end === "a" ? p.g.a : p.g.b;
      const y = Math.round(box.y + (MAP_BOX_H * (i + 1)) / (list.length + 1));
      if (p.end === "a") p.g.y1 = y;
      else p.g.y2 = y;
    });
  }
  const out = new Map<G, MapEdge>();
  for (const gutter of [0, 1] as const) {
    const list = gs.filter((g) => g.gutter === gutter && g.e.label).sort((p, q) => (p.y1 + p.y2) / 2 - (q.y1 + q.y2) / 2 || p.e.from.localeCompare(q.e.from) || p.e.type.localeCompare(q.e.type));
    const ys = list.map((g) => (g.y1 + g.y2) / 2);
    const step = MAP_LABEL_H + LABEL_GAP;
    for (let i = 0; i < ys.length; i++) {
      ys[i] = Math.max(ys[i]!, PAD / 2 + MAP_LABEL_H / 2);
      if (i > 0) ys[i] = Math.max(ys[i]!, ys[i - 1]! + step);
    }
    for (let i = ys.length - 1; i >= 0; i--) {
      const max = i === ys.length - 1 ? height - PAD / 2 - MAP_LABEL_H / 2 : ys[i + 1]! - step;
      ys[i] = Math.min(ys[i]!, max);
    }
    list.forEach((g, i) => {
      const gx = PAD + MAP_BOX_W + gutter * (MAP_BOX_W + COL_GAP);
      const lw = labelWidth(g.e.label);
      const ly = Math.round(ys[i]!);
      out.set(g, edgeOf(g, gx + COL_GAP / 2, ly, lw));
    });
  }
  return gs.map((g) => out.get(g) ?? edgeOf(g, PAD + MAP_BOX_W + g.gutter * (MAP_BOX_W + COL_GAP) + COL_GAP / 2, Math.round((g.y1 + g.y2) / 2), 0));
}

function edgeOf(g: { e: { from: string; to: string; type: LinkType | "unknown"; label: string }; a: MapBox; b: MapBox; sideA: "l" | "r"; sideB: "l" | "r"; y1: number; y2: number }, lx: number, ly: number, lw: number): MapEdge {
  const x1 = g.sideA === "l" ? g.a.x : g.a.x + MAP_BOX_W;
  const x2 = g.sideB === "l" ? g.b.x : g.b.x + MAP_BOX_W;
  const dir = g.sideA === "l" ? -1 : 1;
  // The label's run, entered from the app's side.
  const half = lw / 2;
  const inX = lx - dir * half;
  const outX = lx + dir * half;
  const c1 = (x1 + inX) / 2;
  const same = g.a.x === g.b.x;
  const c2 = same ? outX + dir * 30 : (outX + x2) / 2;
  const d = `M${x1} ${g.y1} C${c1} ${g.y1} ${c1} ${ly} ${inX} ${ly} L${outX} ${ly} C${c2} ${ly} ${c2} ${g.y2} ${x2} ${g.y2}`;
  return { from: g.e.from, to: g.e.to, type: g.e.type, label: g.e.label, d, lx, ly, lw, lh: lw ? MAP_LABEL_H : 0 };
}

/** One line of text, cut at a word near `max` characters, with an ellipsis when cut. */
export function oneLine(text: string, max = 64): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[,;:.\s]+$/, "")}…`;
}

/** Three subjects of sample data for the map's preview (#/map?sample): clearly labelled, never mixed with the record. */
export const SAMPLE_PAGES: GraphPage[] = [
  {
    id: "example-swap.org",
    name: "Example Swap",
    contracts: ["eip155:1:0x1111111111111111111111111111111111111111"],
    controlUnknown: false,
    things: [
      { id: "eip155:1", kind: "chain", name: "Ethereum", what: "The main Ethereum network." },
      { id: "eip155:1:0x2222222222222222222222222222222222222222", kind: "token", name: "EXS", what: "The app's vote token." },
      { id: "eip155:1:0x3333333333333333333333333333333333333333", kind: "wallet", name: "exswap.eth", what: "A shared wallet that needs 3 of 5 signers." },
    ],
    links: [
      { from: "example-swap.org", type: "built_on", to: "eip155:1", line: "L1" },
      { from: "eip155:1:0x2222222222222222222222222222222222222222", type: "token_of", to: "example-swap.org", line: "L2" },
      { from: "example-swap.org", type: "owned_by", to: "eip155:1:0x3333333333333333333333333333333333333333", line: "L3" },
      { from: "example-swap.org", type: "paid_in", to: "eip155:1:0x2222222222222222222222222222222222222222", line: "L4" },
    ],
  },
  {
    id: "example-lend.xyz",
    name: "Example Lend",
    contracts: [],
    controlUnknown: true,
    things: [
      { id: "eip155:1", kind: "chain", name: "Ethereum", what: "The main Ethereum network." },
      { id: "example-swap.org", kind: "app", name: "Example Swap", what: "A token swap app." },
    ],
    links: [
      { from: "example-lend.xyz", type: "built_on", to: "eip155:1", line: "L1" },
      { from: "example-lend.xyz", type: "built_on", to: "example-swap.org", line: "L2" },
    ],
  },
  {
    id: "example-nft.art",
    name: "Example NFT",
    contracts: [],
    controlUnknown: false,
    things: [
      { id: "eip155:8453", kind: "chain", name: "Base", what: "A network built on Ethereum." },
      { id: "eip155:8453:0x4444444444444444444444444444444444444444", kind: "wallet", name: "0x4444444444444444444444444444444444444444", what: "The wallet that deployed the contracts. It holds no admin role." },
      { id: "eip155:8453:0x5555555555555555555555555555555555555555", kind: "contract", name: "Bridge", what: "Moves tokens between networks." },
    ],
    links: [
      { from: "example-nft.art", type: "built_on", to: "eip155:8453", line: "L1" },
      { from: "example-nft.art", type: "deployed_by", to: "eip155:8453:0x4444444444444444444444444444444444444444", line: "L2" },
      { from: "example-nft.art", type: "bridged_by", to: "eip155:8453:0x5555555555555555555555555555555555555555", line: "L4" },
    ],
  },
];
