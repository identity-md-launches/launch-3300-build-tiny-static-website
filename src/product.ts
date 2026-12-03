/**
 * The product-page keys added with rebuild-a6b7859dafbf.txt (revision 39): good_to_know, activity and start_block, and
 * the live "Latest activity" read. Every parser keeps only valid entries, so a page built before these keys parses
 * exactly as it did, and the fallbacks (good_to_know from the checklist) are pure, for tests.
 */
import { decodeEventLog, parseAbiItem, toEventSelector, type AbiEvent } from "viem";
import { rpcFor } from "./ask";
import { isNotChecked, type CheckRow } from "./graph";

export const TONES = ["good", "care", "open"] as const;
export type Tone = (typeof TONES)[number];
export interface GoodToKnow {
  text: string;
  tone: Tone;
  lines: string[];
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
    if (isNotChecked(r.a)) return { text: `${r.q} Nobody has checked this yet.`, tone: "open" as const, lines: [] };
    const yes = /^\s*yes\b/i.test(r.a);
    const no = /^\s*no\b/i.test(r.a);
    const tone: Tone = i < 3 && yes ? "care" : i < 3 && no ? "good" : r.lines.length ? "good" : "open";
    return { text: `${r.q} ${r.a}`, tone, lines: tone === "open" ? [] : r.lines };
  });
}

/* ---------- Latest activity: eth_getLogs from the visitor's browser ---------- */

export const ACTIVITY_LIMIT = 10;
export const ACTIVITY_MAX_REQUESTS = 20;
export const ACTIVITY_CHUNK = 5_000;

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

type Rpc = (chainId: number, method: string, params: unknown[]) => Promise<unknown>;

/** One JSON-RPC call on the chain's public RPCs, the first that answers. */
export const publicRpc: Rpc = async (chainId, method, params) => {
  const urls = rpcFor(chainId);
  if (!urls.length) throw new Error(`no public RPC for chain ${chainId}`);
  let last: unknown = null;
  for (const url of urls) {
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = (await r.json()) as { result?: unknown; error?: { message?: string } };
      if (j.error) throw new Error(j.error.message || "RPC error");
      return j.result;
    } catch (e) {
      last = e;
    }
  }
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

/**
 * Reads the newest uses: per chain, from the newest block back in chunks, one eth_getLogs per chunk for every entry's
 * contract and event at once, until ten are found, start_block is reached or 20 requests are made in all. A range the
 * RPC refuses as too large is halved and asked again (that counts as a request). Newest first.
 */
export async function scanActivity(entries: ActivityEvent[], startBlock: number | null, rpc: Rpc = publicRpc): Promise<{ rows: ActivityRow[]; requests: number; reachedStart: boolean }> {
  const rows: ActivityRow[] = [];
  let requests = 0;
  let reachedStart = true;
  const chains = [...new Set(entries.map((e) => e.chainId))];
  for (const chainId of chains) {
    const mine = entries.filter((e) => e.chainId === chainId);
    const bySel = new Map<string, { e: ActivityEvent; abi: AbiEvent }[]>();
    for (const e of mine) {
      const abi = eventAbi(e.event)!;
      const sel = toEventSelector(abi).toLowerCase();
      bySel.set(sel, [...(bySel.get(sel) ?? []), { e, abi }]);
    }
    const addresses = [...new Set(mine.map((e) => e.address))];
    const latest = Number(BigInt((await rpc(chainId, "eth_blockNumber", [])) as string));
    const floor = Math.max(0, startBlock ?? 0);
    let to = latest;
    let span = ACTIVITY_CHUNK;
    reachedStart = false;
    while (rows.length < ACTIVITY_LIMIT && requests < ACTIVITY_MAX_REQUESTS && to >= floor) {
      const from = Math.max(floor, to - span + 1);
      requests++;
      let logs: RawLog[];
      try {
        logs = (await rpc(chainId, "eth_getLogs", [{ address: addresses, topics: [[...bySel.keys()]], fromBlock: hex(from), toBlock: hex(to) }])) as RawLog[];
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (span > 50 && /range|too many|limit|exceed|10000|block/i.test(msg)) {
          span = Math.max(50, Math.floor(span / 2));
          continue;
        }
        throw e;
      }
      const found: ActivityRow[] = [];
      for (const l of logs ?? []) {
        const cands = bySel.get(String(l.topics?.[0] ?? "").toLowerCase()) ?? [];
        const hit = cands.find((c) => c.e.address === l.address.toLowerCase());
        if (!hit) continue;
        try {
          const d = decodeEventLog({ abi: [hit.abi], topics: l.topics as [`0x${string}`, ...`0x${string}`[]], data: l.data });
          const args = (Array.isArray(d.args) ? {} : d.args) as Record<string, unknown>;
          found.push({ key: `${chainId}:${l.transactionHash}:${l.logIndex}`, chainId, block: Number(BigInt(l.blockNumber)), logIndex: Number(BigInt(l.logIndex)), tx: l.transactionHash, entry: hit.e, args });
        } catch {
          // A log that does not decode with the page's signature is left out.
        }
      }
      rows.push(...found.sort((a, b) => b.block - a.block || b.logIndex - a.logIndex));
      if (from <= floor) {
        reachedStart = true;
        break;
      }
      to = from - 1;
      // Few results: widen the next chunk, up to 50,000 blocks.
      if (!found.length) span = Math.min(50_000, span * 2);
    }
  }
  rows.sort((a, b) => (b.time ?? 0) - (a.time ?? 0) || b.block - a.block || b.logIndex - a.logIndex);
  return { rows: rows.slice(0, ACTIVITY_LIMIT), requests, reachedStart };
}

/** Block times for the rows, one eth_getBlockByNumber per block (failures leave the time out). */
export async function withTimes(rows: ActivityRow[], rpc: Rpc = publicRpc): Promise<ActivityRow[]> {
  const blocks = new Map<string, number>();
  await Promise.all(
    [...new Set(rows.map((r) => `${r.chainId}:${r.block}`))].map(async (k) => {
      const [c, b] = k.split(":").map(Number);
      try {
        const blk = (await rpc(c!, "eth_getBlockByNumber", [hex(b!), false])) as { timestamp?: string } | null;
        if (blk?.timestamp) blocks.set(k, Number(BigInt(blk.timestamp)) * 1000);
      } catch {
        /* time left out */
      }
    }),
  );
  return rows.map((r) => {
    const t = blocks.get(`${r.chainId}:${r.block}`);
    return t ? { ...r, time: t } : r;
  });
}

export const shortAddress = (a: string) => (/^0x[0-9a-fA-F]{40}$/.test(a) ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);

/** A decoded value as words: an address by its ENS name or short form, a big number with separators, bytes shortened. */
export function holeText(v: unknown, names: Map<string, string>): string {
  if (typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v)) return names.get(v.toLowerCase()) ?? shortAddress(v);
  if (typeof v === "bigint") return v.toLocaleString("en-US");
  if (typeof v === "string" && /^0x[0-9a-fA-F]{41,}$/.test(v)) return `${v.slice(0, 10)}…`;
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (Array.isArray(v)) return v.map((x) => holeText(x, names)).join(", ");
  return String(v ?? "");
}

/** The sentence with its holes filled. */
export const fillText = (text: string, args: Record<string, unknown>, names: Map<string, string>) => text.replace(/\{(\w+)\}/g, (_, k: string) => holeText(args[k], names));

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

const EXPLORERS: Record<number, string> = { 1: "https://etherscan.io", 8453: "https://basescan.org", 10: "https://optimistic.etherscan.io", 42161: "https://arbiscan.io", 137: "https://polygonscan.com", 7777777: "https://explorer.zora.energy", 130: "https://uniscan.xyz", 56: "https://bscscan.com", 59144: "https://lineascan.build", 534352: "https://scrollscan.com", 81457: "https://blastscan.io", 100: "https://gnosisscan.io", 11155111: "https://sepolia.etherscan.io", 84532: "https://sepolia.basescan.org" };
export const txUrl = (chainId: number, tx: string) => (EXPLORERS[chainId] ? `${EXPLORERS[chainId]}/tx/${tx}` : "");
export const addressUrl = (chainId: number, a: string) => (EXPLORERS[chainId] ? `${EXPLORERS[chainId]}/address/${a}` : "");
