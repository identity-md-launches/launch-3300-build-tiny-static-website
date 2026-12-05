/**
 * The product-page keys added with rebuild-a6b7859dafbf.txt (revision 39): good_to_know, activity and start_block, and
 * the live "Latest activity" read. Every parser keeps only valid entries, so a page built before these keys parses
 * exactly as it did, and the fallbacks (good_to_know from the checklist) are pure, for tests.
 */
import { decodeEventLog, parseAbiItem, toEventSelector, type AbiEvent } from "viem";
import { rpcFor } from "./ask";
import { RPCS } from "./config";
import { isNotChecked, type CheckRow } from "./graph";

export const TONES = ["good", "care", "open"] as const;
export type Tone = (typeof TONES)[number];
export interface GoodToKnow {
  text: string;
  tone: Tone;
  lines: string[];
  /** Built from the checklist (revision 42): the question, shown as a quiet heading, and the answer under it. */
  q?: string;
  a?: string;
}
export interface ActivityEvent {
  /** The thing id, eip155:<chain>:<address in lower case>. */
  contract: string;
  chainId: number;
  address: `0x${string}`;
  /** The full event signature as the page wrote it, e.g. "Transfer(address indexed from, address indexed to, uint256 value)". */
  event: string;
  /** The sentence with {field} holes. */
  text: string;
  line: string;
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");

/** page.good_to_know: up to five sentences with a known tone; an open entry has no lines; unknown line ids are left out. */
export function parseGoodToKnow(v: unknown, lineIds: Set<string>): GoodToKnow[] {
  const out: GoodToKnow[] = [];
  for (const raw of arr(v)) {
    const o = obj(raw);
    const text = str(o.text, 400);
    const tone = str(o.tone, 10).toLowerCase() as Tone;
    if (!text || !TONES.includes(tone)) continue;
    const lines = tone === "open" ? [] : [...new Set(arr(o.lines).filter((x): x is string => typeof x === "string").map((x) => x.trim()))].filter((x) => lineIds.has(x));
    out.push({ text, tone, lines });
    if (out.length >= 5) break;
  }
  return out;
}

/** The event's ABI item, or null when the signature does not parse. "event " is added when the page left it off. */
export function eventAbi(sig: string): AbiEvent | null {
  const s = sig.trim().replace(/^event\s+/i, "");
  if (!/^[A-Za-z_$][\w$]*\s*\(.*\)$/.test(s)) return null;
  try {
    const item = parseAbiItem(`event ${s}`) as AbiEvent;
    return item.type === "event" ? item : null;
  } catch {
    return null;
  }
}

/** The {holes} a sentence names. */
export const holesOf = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);

/**
 * page.activity: up to five entries whose contract is an eip155 id in things, whose event parses, has named fields and
 * whose holes are all among its fields. Unknown line ids become "".
 */
export function parseActivity(v: unknown, thingIds: Set<string>, lineIds: Set<string>): ActivityEvent[] {
  const out: ActivityEvent[] = [];
  for (const raw of arr(v)) {
    const o = obj(raw);
    const contract = str(o.contract, 120).toLowerCase();
    const m = /^eip155:(\d+):(0x[0-9a-f]{40})$/.exec(contract);
    if (!m || !thingIds.has(contract)) continue;
    const event = str(o.event, 400);
    const abi = eventAbi(event);
    const text = str(o.text, 200);
    if (!abi || !text) continue;
    const fields = new Set(abi.inputs.map((i) => i.name).filter(Boolean) as string[]);
    if (holesOf(text).some((h) => !fields.has(h))) continue;
    const line = str(o.line, 40);
    out.push({ contract, chainId: Number(m[1]), address: m[2] as `0x${string}`, event, text, line: lineIds.has(line) ? line : "" });
    if (out.length >= 5) break;
  }
  return out;
}

/** page.start_block: a whole non-negative block number (a number or a decimal or 0x string), else null. */
export function parseStartBlock(v: unknown): number | null {
  if (typeof v === "number" && Number.isSafeInteger(v) && v >= 0) return v;
  if (typeof v === "string") {
    const t = v.trim().replace(/[,_\s]/g, "");
    const n = /^0x[0-9a-f]+$/i.test(t) ? parseInt(t, 16) : /^\d+$/.test(t) ? Number(t) : NaN;
    if (Number.isSafeInteger(n) && n >= 0) return n;
  }
  return null;
}

/**
 * The Good to know rows a page without good_to_know shows, built from its checklist: a "Not checked yet." answer is
 * open; "No" to a question about changing, minting or pausing protects the user (good), "Yes" could surprise them
 * (care); any other answer resting on lines is good, else open.
 */
export function goodFromChecklist(rows: CheckRow[] | undefined): GoodToKnow[] {
  if (!rows?.length) return [];
  return rows.map((r, i) => {
    if (isNotChecked(r.a)) return { text: `${r.q} Nobody has checked this yet.`, tone: "open" as const, lines: [], q: r.q, a: "Nobody has checked this yet." };
    const yes = /^\s*yes\b/i.test(r.a);
    const no = /^\s*no\b/i.test(r.a);
    const tone: Tone = i < 3 && yes ? "care" : i < 3 && no ? "good" : r.lines.length ? "good" : "open";
    return { text: `${r.q} ${r.a}`, tone, lines: tone === "open" ? [] : r.lines, q: r.q, a: r.a };
  });
}

/* ---------- Latest activity: eth_getLogs from the visitor's browser ---------- */

/** The reader stops at 20 events, at the page's start_block, or after 20 requests, whichever comes first. */
export const ACTIVITY_LIMIT = 20;
export const ACTIVITY_MAX_REQUESTS = 20;
/** Events are asked for in windows of at most 2,000 blocks, newest first: public nodes refuse one query over the whole history. */
export const ACTIVITY_CHUNK = 2_000;
/** What Latest activity says when every public node failed: never a raw error. */
export const ACTIVITY_FAILED = "Could not load activity right now.";

export interface ActivityRow {
  key: string;
  chainId: number;
  block: number;
  logIndex: number;
  tx: string;
  entry: ActivityEvent;
  args: Record<string, unknown>;
  time?: number;
}

/** The pseudo-method of one batched POST that reads several blocks' headers; params are the block numbers in hex. */
export const BLOCK_TIMES = "eth_getBlockByNumber#batch";

/** What one scan learned about each public node: the last one that answered, and the widest range each one allows. */
export interface NodeState {
  /** chain id → the node that answered last. */
  good: Map<number, string>;
  /** node → the widest eth_getLogs range (in blocks) it said it allows. */
  limits: Map<string, number>;
}

/** The POSTs one scan may still send: shared by every chain, endpoint fallback and range retry. */
export interface LogBudget {
  left: number;
  /** POSTs sent so far. */
  sent: number;
  /** What the scan learned about the nodes (kept across its calls). */
  nodes?: NodeState;
}
export class BudgetSpent extends Error {
  constructor() {
    super("The 20 requests are used");
  }
}
/**
 * A node refused the range asked for. limit is the widest range a node said it allows, when one said so; everyNode is
 * true when every node tried refused the range (and none failed for another reason).
 */
export class RangeRefused extends Error {
  constructor(message: string, readonly limit: number | null, readonly everyNode: boolean) {
    super(message);
  }
}
type Rpc = (chainId: number, method: string, params: unknown[], budget?: LogBudget) => Promise<unknown>;

/** How long one node may take to answer before the next one is tried. */
export const ACTIVITY_TIMEOUT = { ms: 6_000 };

/** A refusal of the range asked for (not a rate limit). */
export const isRangeError = (msg: string) => !/rate.?limit/i.test(msg) && /range|too many|limit|exceed|10000|max\w*\s+\d[\d,]*\s*blocks?|blocks?\s+(range|max|limit)/i.test(msg);

/** The widest range a refusal names ("ranges over 100 blocks are not supported" → 100); null when it names none. */
export function rangeLimitOf(msg: string): number | null {
  const nums = msg
    .replace(/0x[0-9a-f]+/gi, " ")
    .replace(/(\d),(\d{3})/g, "$1$2")
    .match(/\d+/g)
    ?.map(Number)
    .filter((n) => n >= 10 && n <= 100_000);
  return nums?.length ? Math.min(...nums) : null;
}

/** The public nodes Latest activity tries for a chain: the chain's first public node, the Intake's nodes, then the rest. */
export function activityRpcs(chainId: number): string[] {
  const pub = rpcFor(chainId);
  const intake = chainId === 1 ? RPCS.map((r) => r.url) : [];
  return [...new Set([...pub.slice(0, 1), ...intake, ...pub.slice(1)])];
}

/** The block range an eth_getLogs call asks for, in blocks; null for any other call. */
const spanOfCall = (method: string, params: unknown[]): number | null => {
  if (method !== "eth_getLogs") return null;
  const q = params[0] as { fromBlock?: string; toBlock?: string } | undefined;
  if (!q?.fromBlock || !q.toBlock) return null;
  return Number(BigInt(q.toBlock) - BigInt(q.fromBlock)) + 1;
};

/** A node's error message from its answer body: the JSON-RPC error message when there is one. */
const messageOf = (body: string): string => {
  try {
    const j = JSON.parse(body) as { error?: { message?: string } | string; message?: string };
    return (typeof j.error === "string" ? j.error : j.error?.message) || j.message || "";
  } catch {
    return "";
  }
};

/**
 * One JSON-RPC call on the chain's public nodes, the first that answers, each given ACTIVITY_TIMEOUT to answer. With a
 * budget, every POST (eth_blockNumber, eth_getLogs, a batch of block reads), a fallback node included, is charged to it
 * before it is sent; an empty budget throws BudgetSpent. The node that answered last is tried first; a node that said it
 * allows a narrower range than asked is skipped. A range refusal from any node is kept (with the limit it named) and
 * thrown as RangeRefused when no node answered, so the window can be read again, narrower, on a node that allows it;
 * the error of a node that failed for another reason (HTTP 403, a timeout) never hides it.
 */
export const publicRpc: Rpc = async (chainId, method, params, budget) => {
  const all = activityRpcs(chainId);
  if (!all.length) throw new Error(`no public RPC for chain ${chainId}`);
  const nodes = budget?.nodes;
  const span = spanOfCall(method, params);
  const fits = (u: string) => span === null || !nodes?.limits.has(u) || nodes.limits.get(u)! >= span;
  const good = nodes?.good.get(chainId);
  const known = all.filter((u) => span !== null && nodes?.limits.has(u) && fits(u));
  const urls = [...new Set([...(good && fits(good) ? [good] : []), ...known, ...all])].filter(fits);
  if (!urls.length) {
    const widest = Math.max(...all.map((u) => nodes?.limits.get(u) ?? 0));
    throw new RangeRefused("No node allows this range", widest || null, true);
  }
  let last: unknown = null;
  let range = null as { msg: string; limit: number | null } | null;
  let other = false;
  const batch = method === BLOCK_TIMES;
  for (const url of urls) {
    if (budget) {
      if (budget.left <= 0) break;
      budget.left--;
      budget.sent++;
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ACTIVITY_TIMEOUT.ms);
    try {
      // A batch of block reads is one POST: a JSON-RPC array, answered in any order.
      const body = batch ? params.map((b, i) => ({ jsonrpc: "2.0", id: i + 1, method: "eth_getBlockByNumber", params: [b, false] })) : { jsonrpc: "2.0", id: 1, method, params };
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal });
      if (!r.ok) {
        // The JSON-RPC error a node sends with a 4xx or 5xx is read too: it may name the range the node allows.
        const msg = messageOf(await r.text().catch(() => ""));
        throw new Error(`HTTP ${r.status}${msg ? `: ${msg}` : ""}`);
      }
      let result: unknown;
      if (batch) {
        const list = (await r.json()) as { id?: number; result?: unknown }[];
        if (!Array.isArray(list)) throw new Error("No batch answer");
        result = params.map((_, i) => list.find((x) => x?.id === i + 1)?.result ?? null);
      } else {
        const j = (await r.json()) as { result?: unknown; error?: { message?: string } };
        if (j.error) throw new Error(j.error.message || "RPC error");
        result = j.result;
      }
      nodes?.good.set(chainId, url);
      return result;
    } catch (e) {
      const msg = ctl.signal.aborted ? `${url} did not answer in time` : e instanceof Error ? e.message : String(e);
      last = new Error(msg);
      if (span !== null && isRangeError(msg)) {
        const limit = rangeLimitOf(msg.replace(/^HTTP \d+: /, ""));
        if (limit !== null && limit < span) nodes?.limits.set(url, limit);
        if (!range || (limit !== null && (range.limit === null || limit > range.limit))) range = { msg, limit: limit !== null && limit < span ? limit : range?.limit ?? null };
      } else other = true;
    } finally {
      clearTimeout(timer);
    }
  }
  const refused = range as { msg: string; limit: number | null } | null;
  if (refused) throw new RangeRefused(refused.msg, refused.limit, !other);
  if (last === null && budget && budget.left <= 0) throw new BudgetSpent();
  throw last instanceof Error ? last : new Error("The RPC did not answer");
};

const hex = (n: number) => `0x${n.toString(16)}`;

interface RawLog {
  address: string;
  topics: `0x${string}`[];
  data: `0x${string}`;
  blockNumber: string;
  transactionHash: string;
  logIndex: string;
}

/** At most this many POSTs for one call, endpoint fallbacks included: each public node of the chain is tried in turn. */
export const ACTIVITY_CALL_POSTS = 5;

interface ChainScan {
  chainId: number;
  bySel: Map<string, { e: ActivityEvent; abi: AbiEvent }[]>;
  addresses: string[];
  head: number;
  to: number;
  floor: number;
  span: number;
  maxSpan: number;
  reached: boolean;
  done: boolean;
  read: boolean;
  err: string | null;
  unread: boolean;
}

/** Rough block times for ordering a row whose block time could not be read (never shown as a time). */
const blockMs = (chainId: number) => (chainId === 1 ? 12_000 : 2_000);

/**
 * Reads the newest uses, in at most 20 POSTs in all: every eth_blockNumber, eth_getLogs, endpoint fallback, smaller
 * range retry and batch of block reads counts. Every chain the entries list gets its head and its newest chunk read
 * before any chain reads further back; a chain that fails (no public RPC, an error) is reported and the others carry
 * on. The chains are then read in turn, newest block back, while fewer than ten rows are found or a chain's next
 * unscanned block could still be newer than the tenth row, until every chain reached its floor or the budget is spent.
 * One POST per chain is kept back for the rows' block times (one batch per chain). A row whose block time cannot be
 * read is kept and shown without a time; it is ordered by an estimate from its block number. The floor is start_block
 * on the main contract's chain only (mainChain; the first entry's chain when no main contract is known) and block 0
 * elsewhere. An RPC error that no later read resolved is returned as error, and thrown when no row was found.
 */
export async function scanActivity(
  entries: ActivityEvent[],
  startBlock: number | null,
  rpc: Rpc = publicRpc,
  mainChain: number | null = null,
): Promise<{ rows: ActivityRow[]; requests: number; reachedStart: boolean; error: string | null; chains: { chainId: number; error: string | null; unread?: boolean }[] }> {
  const budget: LogBudget = { left: ACTIVITY_MAX_REQUESTS, sent: 0 };
  const nodes: NodeState = { good: new Map(), limits: new Map() };
  /**
   * One call. It may spend at most `budget.left - keep` POSTs (and at most ACTIVITY_CALL_POSTS, so one endpoint
   * fallback chain cannot use the others' share): the POSTs kept back are other chains' reserved first reads. Every
   * POST, fallbacks included, is charged; a custom rpc that charges nothing is charged one.
   */
  const call = async (chainId: number, method: string, params: unknown[], keep = 0) => {
    const sub: LogBudget = { left: Math.min(ACTIVITY_CALL_POSTS, budget.left - keep), sent: 0, nodes };
    if (sub.left <= 0) throw new BudgetSpent();
    try {
      return await rpc(chainId, method, params, sub);
    } finally {
      const spent = Math.max(1, sub.sent);
      budget.left -= spent;
      budget.sent += spent;
    }
  };
  const chainIds = [...new Set(entries.map((e) => e.chainId))];
  const home = mainChain === null ? chainIds[0] : chainIds.includes(mainChain) ? mainChain : null;
  // Heads one chain at a time: each keeps back one POST for every chain whose head is still unread and one for every
  // chain's first eth_getLogs, so a fallback on one chain never takes another chain's first read.
  const chains: ChainScan[] = [];
  for (const [i, chainId] of chainIds.entries()) chains.push(await (async (): Promise<ChainScan> => {
      const mine = entries.filter((e) => e.chainId === chainId);
      const bySel = new Map<string, { e: ActivityEvent; abi: AbiEvent }[]>();
      for (const e of mine) {
        const abi = eventAbi(e.event)!;
        const sel = toEventSelector(abi).toLowerCase();
        bySel.set(sel, [...(bySel.get(sel) ?? []), { e, abi }]);
      }
      let latest = 0;
      let err: string | null = null;
      let headRead = true;
      try {
        latest = Number(BigInt((await call(chainId, "eth_blockNumber", [], chainIds.length - 1 - i + chainIds.length)) as string));
      } catch (e) {
        err = e instanceof Error ? e.message : String(e);
        if (e instanceof BudgetSpent) headRead = false;
      }
      const floor = chainId === home ? Math.min(latest, Math.max(0, startBlock ?? 0)) : 0;
      return {
        chainId,
        bySel,
        addresses: [...new Set(mine.map((e) => e.address))],
        head: latest,
        to: latest,
        floor,
        span: ACTIVITY_CHUNK,
        maxSpan: ACTIVITY_CHUNK,
        /** The floor was read. */
        reached: false,
        /** Stopped: floor reached, a failure, or its next block is older than the tenth row. */
        done: err !== null,
        /** Read at least once. */
        read: false,
        /** The last read's error, cleared by a later read that worked. */
        err,
        /** Its logs were never asked for: the 20 requests ran out first. */
        unread: !headRead,
      };
    })());
  const rows: ActivityRow[] = [];
  const times = new Map<string, number>();
  /**
   * POSTs kept back for the block times: one per chain still able to hold rows. Block times are optional, so nothing
   * is kept for them until every chain has had its first eth_getLogs.
   */
  const reserve = () => (chains.some((c) => !c.read && !c.done) ? 0 : chains.filter((c) => rows.some((r) => r.chainId === c.chainId)).length);
  /** POSTs kept back so every chain not read yet still gets its first eth_getLogs. */
  const unread = (self: ChainScan) => chains.filter((c) => c !== self && !c.read && !c.done).length;
  const keepFor = (c: ChainScan) => reserve() + unread(c);
  const readChunk = async (c: ChainScan) => {
    for (;;) {
      if (budget.left <= keepFor(c)) {
        if (!c.read && !c.done) c.unread = true;
        return false;
      }
      const from = Math.max(c.floor, c.to - c.span + 1);
      let logs: RawLog[];
      try {
        logs = ((await call(c.chainId, "eth_getLogs", [{ address: c.addresses, topics: [[...c.bySel.keys()]], fromBlock: hex(from), toBlock: hex(c.to) }], keepFor(c))) as RawLog[]) ?? [];
      } catch (e) {
        if (e instanceof BudgetSpent) {
          if (!c.read && !c.done) c.unread = true;
          return false;
        }
        const msg = e instanceof Error ? e.message : String(e);
        c.err = msg;
        const refused = e instanceof RangeRefused ? e : isRangeError(msg) ? new RangeRefused(msg, rangeLimitOf(msg), true) : null;
        if (refused) {
          // The same window again, narrower: as wide as a node said it allows, else half. Only when every node refused
          // the range is the chain's widest window lowered; otherwise the next windows go back to 2,000 blocks on the
          // nodes that allow it.
          const next = refused.limit !== null && refused.limit < c.span ? refused.limit : c.span > 50 ? Math.max(50, Math.floor(c.span / 2)) : c.span;
          if (next < c.span) {
            if (refused.everyNode) c.maxSpan = next;
            c.span = next;
            continue;
          }
        }
        c.read = c.done = true;
        return true;
      }
      c.read = true;
      c.unread = false;
      c.err = null;
      for (const l of logs) {
        const cands = c.bySel.get(String(l.topics?.[0] ?? "").toLowerCase()) ?? [];
        const hit = cands.find((x) => x.e.address === String(l.address).toLowerCase());
        if (!hit) continue;
        try {
          const d = decodeEventLog({ abi: [hit.abi], topics: l.topics as [`0x${string}`, ...`0x${string}`[]], data: l.data });
          const args = (Array.isArray(d.args) ? {} : d.args) as Record<string, unknown>;
          rows.push({ key: `${c.chainId}:${l.transactionHash}:${l.logIndex}`, chainId: c.chainId, block: Number(BigInt(l.blockNumber)), logIndex: Number(BigInt(l.logIndex)), tx: l.transactionHash, entry: hit.e, args });
        } catch {
          // A log that does not decode with the page's signature is left out.
        }
      }
      if (from <= c.floor) c.reached = c.done = true;
      c.to = from - 1;
      // The next window is as wide again as the chain allows (2,000 blocks, or what every node refused): a narrower
      // retry was for the one node that allows it, and the others serve 2,000 blocks.
      c.span = c.maxSpan;
      return true;
    }
  };
  /** Reads the missing block times of one chain in one batched POST; a failure leaves them out. */
  const timesFor = async (chainId: number, blocks: number[]) => {
    const want = [...new Set(blocks)].filter((b) => !times.has(`${chainId}:${b}`));
    if (!want.length || budget.left <= 0) return;
    try {
      const got = (await call(chainId, BLOCK_TIMES, want.map(hex))) as ({ timestamp?: string } | null)[];
      want.forEach((b, i) => {
        const ts = got?.[i]?.timestamp;
        if (ts) times.set(`${chainId}:${b}`, Number(BigInt(ts)) * 1000);
      });
    } catch {
      /* times left out: the rows stay, without a time */
    }
  };
  const sortKey = (r: ActivityRow) => {
    const t = times.get(`${r.chainId}:${r.block}`);
    if (t !== undefined) return t;
    const c = chains.find((x) => x.chainId === r.chainId);
    // Nearest known time on the same chain, moved by the block distance; else counted back from now.
    let best: [number, number] | null = null;
    for (const [k, v] of times) {
      const [ch, b] = k.split(":").map(Number) as [number, number];
      if (ch === r.chainId && (!best || Math.abs(b - r.block) < Math.abs(best[0] - r.block))) best = [b, v];
    }
    if (best) return best[1] + (r.block - best[0]) * blockMs(r.chainId);
    return Date.now() - ((c?.head ?? r.block) - r.block) * blockMs(r.chainId);
  };
  const newestFirst = (a: ActivityRow, b: ActivityRow) => sortKey(b) - sortKey(a) || (a.chainId === b.chainId ? b.block - a.block || b.logIndex - a.logIndex : a.chainId - b.chainId);
  // Every chain's newest chunk first, then in turn while a chain could still hold one of the ten newest.
  for (const c of chains) if (!c.done) await readChunk(c);
  for (;;) {
    let open = chains.filter((c) => !c.done);
    if (!open.length) break;
    if (rows.length >= ACTIVITY_LIMIT) {
      if (open.length === 1 && chains.length === 1) break;
      // Across chains: one batch per chain for the rows' and the next unscanned block's times.
      if (budget.left <= reserve() + chains.length) break;
      for (const c of chains) await timesFor(c.chainId, [...rows.filter((r) => r.chainId === c.chainId).map((r) => r.block), ...(c.done ? [] : [c.to])]);
      const tenth = sortKey([...rows].sort(newestFirst)[ACTIVITY_LIMIT - 1]!);
      for (const c of open) {
        const t = times.get(`${c.chainId}:${c.to}`) ?? Date.now() - (c.head - c.to) * blockMs(c.chainId);
        if (t < tenth) c.done = true;
      }
      open = open.filter((c) => !c.done);
      if (!open.length) break;
    }
    let progressed = false;
    for (const c of open) if (await readChunk(c)) progressed = true;
    if (!progressed) break;
  }
  rows.sort(newestFirst);
  const top = rows.slice(0, ACTIVITY_LIMIT);
  for (const c of chains) {
    const mine = top.filter((r) => r.chainId === c.chainId).map((r) => r.block);
    if (mine.length) await timesFor(c.chainId, mine);
  }
  const timed = top.map((r) => {
    const t = times.get(`${r.chainId}:${r.block}`);
    return t ? { ...r, time: t } : r;
  });
  timed.sort(newestFirst);
  const error = chains.find((c) => c.err)?.err ?? null;
  if (!timed.length && error) throw new Error(error);
  const main = home === null ? undefined : chains.find((c) => c.chainId === home);
  return { rows: timed, requests: budget.sent, reachedStart: startBlock !== null && !!main?.reached, error, chains: chains.map((c) => ({ chainId: c.chainId, error: c.err, unread: c.unread })) };
}

/** Block times for the rows in one batched POST per chain (failures leave the time out; the rows stay). */
export async function withTimes(rows: ActivityRow[], rpc: Rpc = publicRpc, cache = new Map<string, number>()): Promise<ActivityRow[]> {
  const byChain = new Map<number, number[]>();
  for (const r of rows) if (!cache.has(`${r.chainId}:${r.block}`)) byChain.set(r.chainId, [...(byChain.get(r.chainId) ?? []), r.block]);
  await Promise.all(
    [...byChain].map(async ([chainId, blocks]) => {
      const want = [...new Set(blocks)];
      try {
        const got = (await rpc(chainId, BLOCK_TIMES, want.map(hex))) as ({ timestamp?: string } | null)[];
        want.forEach((b, i) => {
          const ts = got?.[i]?.timestamp;
          if (ts) cache.set(`${chainId}:${b}`, Number(BigInt(ts)) * 1000);
        });
      } catch {
        /* left out */
      }
    }),
  );
  return rows.map((r) => {
    const t = cache.get(`${r.chainId}:${r.block}`);
    return t ? { ...r, time: t } : r;
  });
}

/** In charge on the side column and a card: the short answer, else its first sentence cut at 60 characters. */
export function cutShort(text: string, max = 60): string {
  const t = text.trim().replace(/\s+/g, " ");
  const first = /^(.+?[.!?])(?:\s|$)/.exec(t)?.[1] ?? t;
  if (first.length <= max) return first;
  return `${first.slice(0, max - 1).replace(/[\s,;:]+\S*$/, "")}…`;
}
export const shortAnswer = (a: { text: string; short?: string } | undefined): string => (a ? (a.short?.trim() ? a.short.trim() : cutShort(a.text)) : "");
export const wordCount = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;


export const shortAddress = (a: string) => (/^0x[0-9a-fA-F]{40}$/.test(a) ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);

/** A decoded value as words: an address by its ENS name or short form, a big number with separators, bytes shortened. */
export function holeText(v: unknown, names: Map<string, string>, keepFull = false): string {
  if (typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v)) return names.get(v.toLowerCase()) ?? (keepFull ? v : shortAddress(v));
  if (typeof v === "bigint") return v.toLocaleString("en-US");
  if (typeof v === "string" && /^0x[0-9a-fA-F]{41,}$/.test(v)) return `${v.slice(0, 10)}…`;
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (Array.isArray(v)) return v.map((x) => holeText(x, names, keepFull)).join(", ");
  return String(v ?? "");
}

/**
 * The sentence with its holes filled. keepFull leaves an unnamed address whole, so the renderer (AddrText) can show
 * it in the address rule's short monospace form with the full address as its tooltip.
 */
export const fillText = (text: string, args: Record<string, unknown>, names: Map<string, string>, keepFull = false) =>
  text.replace(/\{(\w+)\}/g, (_, k: string) => holeText(args[k], names, keepFull));

/** Addresses among the rows' values (for ENS names), each once, at most 20. */
export const addressesIn = (rows: ActivityRow[]): string[] =>
  [...new Set(rows.flatMap((r) => holesOf(r.entry.text).map((h) => r.args[h]).flat()).filter((v): v is string => typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v)).map((v) => v.toLowerCase()))].slice(0, 20);

/** "3 minutes ago", "2 days ago". */
export function agoText(t: number | undefined, now = Date.now()): string {
  if (!t) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  const u: [number, string][] = [[31_536_000, "year"], [2_592_000, "month"], [86_400, "day"], [3_600, "hour"], [60, "minute"]];
  for (const [n, w] of u) if (s >= n) {
    const k = Math.floor(s / n);
    return `${k} ${w}${k === 1 ? "" : "s"} ago`;
  }
  return "just now";
}

/** A transaction explorer for every chain the activity reader has a public RPC for (ASK_RPCS). */
export const EXPLORERS: Record<number, string> = {
  1: "https://etherscan.io",
  8453: "https://basescan.org",
  10: "https://optimistic.etherscan.io",
  42161: "https://arbiscan.io",
  42170: "https://nova.arbiscan.io",
  137: "https://polygonscan.com",
  7777777: "https://explorer.zora.energy",
  130: "https://uniscan.xyz",
  56: "https://bscscan.com",
  43114: "https://snowtrace.io",
  100: "https://gnosisscan.io",
  59144: "https://lineascan.build",
  534352: "https://scrollscan.com",
  324: "https://explorer.zksync.io",
  81457: "https://blastscan.io",
  250: "https://ftmscan.com",
  5000: "https://mantlescan.xyz",
  34443: "https://explorer.mode.network",
  42220: "https://celoscan.io",
  1284: "https://moonbeam.moonscan.io",
  25: "https://explorer.cronos.org",
  146: "https://sonicscan.org",
  80094: "https://berascan.com",
  1868: "https://soneium.blockscout.com",
  57073: "https://explorer.inkonchain.com",
  480: "https://worldscan.org",
  252: "https://fraxscan.com",
  1101: "https://zkevm.polygonscan.com",
  17000: "https://holesky.etherscan.io",
  11155111: "https://sepolia.etherscan.io",
  84532: "https://sepolia.basescan.org",
  11155420: "https://sepolia-optimism.etherscan.io",
  421614: "https://sepolia.arbiscan.io",
};
export const txUrl = (chainId: number, tx: string) => (EXPLORERS[chainId] ? `${EXPLORERS[chainId]}/tx/${tx}` : "");
export const addressUrl = (chainId: number, a: string) => (EXPLORERS[chainId] ? `${EXPLORERS[chainId]}/address/${a}` : "");
