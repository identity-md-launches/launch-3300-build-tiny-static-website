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
/** Link types the map puts on the left ("Who can change it"); every other type goes right. */
export const CONTROL_TYPES: readonly LinkType[] = ["can_change", "owned_by", "deployed_by"];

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
    out[k] = isNotChecked(text) ? { text: NOT_CHECKED, lines: [] } : { text, lines: ids(a.lines, lineIds) };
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
export function usedBy(subjectId: string, pages: GraphPage[]): GraphPage[] {
  const me = pages.find((p) => p.id === subjectId);
  const own = me ? ownIds(me) : new Set([graphIdOf(subjectId)]);
  return pages.filter((p) => p.id !== subjectId && p.links.some((l) => l.from !== l.to && own.has(l.to) && (l.from === graphIdOf(p.id) || ownIds(p).has(l.from))));
}

/** The pages whose links point at this thing id. */
export function pagesPointingAt(id: string, pages: GraphPage[]): GraphPage[] {
  return pages.filter((p) => p.links.some((l) => l.to === id));
}

/** The name to show for an id: the page's thing, another page's thing, the page it is, else the short id. */
export function nameOf(id: string, own: Thing[], pages: GraphPage[]): string {
  return own.find((t) => t.id === id)?.name ?? pageOfId(id, pages)?.name ?? pages.flatMap((p) => p.things).find((t) => t.id === id)?.name ?? shortId(id);
}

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
  /** Graph id; "" for a "not checked yet" placeholder. */
  id: string;
  col: 0 | 1 | 2;
  name: string;
  kind: ThingKind | "subject" | "unknown";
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
const COL_GAP = 140;
const PAD = 16;

/**
 * Three columns: things a subject points at with can_change, owned_by or deployed_by on the left; every subject with
 * links in the middle; the rest on the right. A thing several subjects point at is one box. Positions are computed
 * (no physics): middle boxes in name order; side boxes ordered by the mean row of the subjects pointing at them.
 * A subject without a who_controls_it answer and with no left link gets a dashed "not checked yet" box.
 */
export function layoutMap(pages: GraphPage[], on: Set<LinkType>): MapLayout {
  const subjects = pages.filter((p) => p.links.length > 0).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const subjectBox = new Map<string, MapBox>();
  const boxes: MapBox[] = [];
  const edges: MapEdge[] = [];
  subjects.forEach((p, i) => {
    const b: MapBox = { key: `s:${p.id}`, id: graphIdOf(p.id), col: 1, name: p.name, kind: "subject", x: 0, y: i, subject: p.id };
    subjectBox.set(p.id, b);
    boxes.push(b);
  });
  const side = new Map<string, { box: MapBox; rows: number[] }>();
  subjects.forEach((p, row) => {
    const own = ownIds(p);
    let left = 0;
    for (const l of p.links) {
      if (!on.has(l.type) || !own.has(l.from) || own.has(l.to)) continue;
      const col: 0 | 2 = CONTROL_TYPES.includes(l.type) ? 0 : 2;
      if (col === 0) left++;
      const target = pageOfId(l.to, subjects.filter((x) => x.id !== p.id));
      const key = target ? `s:${target.id}` : `${col}:${l.to}`;
      // Another subject already in the middle column: the arrow runs to its box.
      if (!target) {
        const cur = side.get(key);
        if (cur) cur.rows.push(row);
        else
          side.set(key, {
            box: { key, id: l.to, col, name: nameOf(l.to, p.things, pages), kind: p.things.find((t) => t.id === l.to)?.kind ?? "app", x: 0, y: 0 },
            rows: [row],
          });
      }
      if (!edges.some((e) => e.from === `s:${p.id}` && e.to === key && e.type === l.type)) edges.push({ from: `s:${p.id}`, to: key, type: l.type, label: LINK_WORDS[l.type] });
    }
    if (p.controlUnknown && left === 0) {
      const key = `u:${p.id}`;
      side.set(key, { box: { key, id: "", col: 0, name: "not checked yet", kind: "unknown", x: 0, y: 0 }, rows: [row] });
      edges.push({ from: `s:${p.id}`, to: key, type: "unknown", label: "" });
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
  const rows = Math.max(1, ...cols.map((c) => c.length));
  const height = PAD * 2 + rows * MAP_BOX_H + (rows - 1) * GAP_Y;
  cols.forEach((list, c) => {
    const h = list.length * MAP_BOX_H + Math.max(0, list.length - 1) * GAP_Y;
    const top = PAD + (height - PAD * 2 - h) / 2;
    list.forEach((b, i) => {
      b.col = c as 0 | 1 | 2;
      b.x = PAD + c * (MAP_BOX_W + COL_GAP);
      b.y = Math.round(top + i * (MAP_BOX_H + GAP_Y));
    });
  });
  return { boxes: cols.flat(), edges, width: PAD * 2 + 3 * MAP_BOX_W + 2 * COL_GAP, height, boxW: MAP_BOX_W, boxH: MAP_BOX_H };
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
      { id: "eip155:8453:0x4444444444444444444444444444444444444444", kind: "wallet", name: "Deployer", what: "The wallet that deployed the contracts." },
      { id: "eip155:8453:0x5555555555555555555555555555555555555555", kind: "contract", name: "Bridge", what: "Moves tokens between networks." },
    ],
    links: [
      { from: "example-nft.art", type: "built_on", to: "eip155:8453", line: "L1" },
      { from: "example-nft.art", type: "deployed_by", to: "eip155:8453:0x4444444444444444444444444444444444444444", line: "L2" },
      { from: "example-nft.art", type: "can_change", to: "eip155:8453:0x4444444444444444444444444444444444444444", line: "L3" },
      { from: "example-nft.art", type: "bridged_by", to: "eip155:8453:0x5555555555555555555555555555555555555555", line: "L4" },
    ],
  },
];
