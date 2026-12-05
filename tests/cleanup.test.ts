/**
 * Clean-up pass (rule R1, items 2, 3, 5, 6, 8 and 10). tests/fixtures/pages.json holds every stored page: the page each
 * subject on the record shows, as the site reads it (written with the site's own reader on 2026-12-05; nine subjects).
 */
import "./mini-dom";
import "./legacy-gate";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { answeredOf, appFacts, factsSourceOfPage, firstUsable, needsRebuildOf, pictureLogoOf, pictureOf, readFirstUsable } from "../src/facts";
import { splitDigests } from "../src/digest";
import { AppRow, GraphNamesContext, RecentCard } from "../src/HomeViews";
import { cardOf, graphPages, type RecordModel, type SubjectSummary } from "../src/model";
import type { Page } from "../src/page";
import { ACTIVITY_CHUNK, ACTIVITY_FAILED, ACTIVITY_MAX_REQUESTS, ACTIVITY_TIMEOUT, activityRpcs, parseActivity, publicRpc, scanActivity, type ActivityEvent } from "../src/product";
import { toEventSelector } from "viem";
import { ProductHeader, ShotRow, SideColumn } from "../src/ProductPage";
import { mount, until } from "./mini-dom";
import { layoutMap, LINK_TYPES } from "../src/graph";
import { PAGE_BROKEN } from "../src/research";
import { ACTIONS } from "../src/config";
import { isFailedPage, readQuickPage } from "../src/useActivity";

interface Stored {
  id: string;
  latest: { req: { kind: string; requestId: string } };
  pics?: { req: { kind: string; requestId: string }; pictures: never };
  page: Page;
}
const stored = JSON.parse(readFileSync("tests/fixtures/pages.json", "utf8")) as Stored[];

/** Each stored page's page job, with a logo of its own (a distinct data URL), so a logo taken from elsewhere shows up. */
const logoOf = (id: string) => `data:image/png;base64,${Buffer.from(id).toString("base64")}`;
const latestOf = (x: Stored) => ({ ...x.latest, logo: logoOf(x.id), logoHash: `h-${x.id}` });

/** A Home summary of a stored page, as subjectSummaries builds it from the page's digest (cardOf, pictureLogoOf). */
const summaryOf = (x: Stored): SubjectSummary => ({ id: x.id, name: x.page.name || x.id, oneLine: x.page.oneLine, hasPage: true, logo: pictureLogoOf(x.page, latestOf(x), x.pics as never).url, ...cardOf(x.page, x.latest as never, x.pics as never) }) as unknown as SubjectSummary;
const summaries = stored.map(summaryOf);
const graph = graphPages(summaries);

const unescape = (h: string) => h.replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const text = (h: string) => unescape(h.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
const inCtx = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(GraphNamesContext.Provider, { value: graph }, el));
const srcOf = (h: string, cls: string) => unescape(new RegExp(`<img class="${cls}" src="([^"]*)"`).exec(h)?.[1] ?? "") || null;
const logoSrc = (h: string) => unescape(/<span class="logo[^"]*logo-img"[^>]*><img src="([^"]*)"/.exec(h)?.[1] ?? "") || null;

/**
 * Deterministic screenshot reads: only the last listed slot is a usable capture (1280 by 800); the others are a full-
 * page capture, a 1 by 1 placeholder and a failed check, in turn.
 */
function readerFor(id: string, slots: number[]) {
  return async (slot: number) => {
    const i = slots.indexOf(slot);
    if (i === slots.length - 1) return { url: `data:image/png;base64,shot-${id}-${slot}`, width: 1280, height: 800 };
    if (i % 3 === 0) return { url: `data:image/png;base64,tall-${slot}`, width: 1280, height: 4000 };
    if (i % 3 === 1) return { url: `data:image/png;base64,px-${slot}`, width: 1, height: 1 };
    throw new Error("hash mismatch");
  };
}

type ShotReader = (slot: number) => Promise<{ url: string | null; width?: number; height?: number }>;
/**
 * The artifact reader every screenshot goes through (src/api.ts fetchShot), mocked: the card's own reader
 * (useCardShot) and the page's screenshot row (ShotRow) both read through it, so the test sees what they choose.
 */
const shots = vi.hoisted(() => ({ read: null as null | ((slot: number) => Promise<unknown>), pending: 0, calls: 0 }));
vi.mock("../src/api", async (orig) => {
  const real = await orig<typeof import("../src/api")>();
  return {
    ...real,
    fetchShot: async (_r: unknown, _c: unknown, _job: unknown, slot: number) => {
      shots.calls++;
      shots.pending++;
      try {
        return await shots.read!(slot);
      } finally {
        shots.pending--;
      }
    },
  };
});
/** The page job as the activity list holds it once its result is in: what the card and the screenshot row read. */
const activityOf = (x: Stored) => ({ req: { ...x.latest.req, subject: x.id }, completion: { requestId: x.latest.req.requestId }, jobId: `job-${x.id}` });

/** Mounts a component with the given screenshot reader, waits until its reads finish and its markup settles. */
async function shown(el: ReturnType<typeof createElement>, read: ShotReader) {
  shots.read = read;
  shots.calls = 0;
  const v = await mount(createElement(GraphNamesContext.Provider, { value: graph }, el));
  let last = "";
  let still = 0;
  await until(() => {
    const h = v.html();
    still = shots.pending === 0 && h === last ? still + 1 : 0;
    last = h;
    return still >= 4;
  });
  const h = v.html();
  v.unmount();
  return h;
}

/** The card as RecentCard renders it after its own screenshot reads (useCardShot through fetchShot). */
async function cardShows(s: SubjectSummary, read: ShotReader, x?: Stored) {
  const item = x ?? stored.find((y) => y.id === s.id)!;
  const h = await shown(createElement("ul", null, createElement(RecentCard, { s, items: [activityOf(item)] as never })), read);
  const p = (cls: string, label: string) => {
    const v = new RegExp(`<p class="${cls}">(.*?)</p>`).exec(h)?.[1];
    return v ? text(v).replace(new RegExp(`^${label}: `), "") : "";
  };
  return { inCharge: p("rcard-charge", "In charge"), builtOn: p("rcard-charge rcard-built", "Built on"), flag: h.includes("Needs a rebuild"), shot: srcOf(h, "rcard-shot"), tile: srcOf(h, "rcard-logo"), logo: logoSrc(h) };
}
function rowShows(s: SubjectSummary) {
  const h = inCtx(createElement("table", null, createElement("tbody", null, createElement(AppRow, { s, used: 0 }))));
  const cells = [...h.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((m) => text(m[1]!));
  const dash = (v: string) => (v === "–" ? "" : v);
  return { inCharge: dash(cells[1]!), builtOn: dash(cells[2]!), flag: h.includes("Needs a rebuild"), logo: logoSrc(h) };
}
/** The page as Record's Overview renders it: one appFacts for the header and the side column, and the screenshot row as mounted. */
async function pageShows(x: Stored, read: ShotReader) {
  const me = graph.find((p) => p.id === x.id) ?? null;
  const m = { subject: { id: x.id }, sections: [], page: x.page } as unknown as RecordModel;
  const facts = appFacts(factsSourceOfPage(x.id, x.page, cardOf(x.page, x.latest as never, x.pics as never), pictureLogoOf(x.page, latestOf(x), x.pics as never).url), graph);
  const side = renderToStaticMarkup(createElement(SideColumn, { m, page: x.page, name: x.page.name || x.id, me, graph, facts }));
  const head = renderToStaticMarkup(createElement(ProductHeader, { m, name: x.page.name || x.id, latest: undefined, logo: facts.picture.logo }));
  const dd = (k: string) => text((new RegExp(`<dt>${k}</dt><dd[^>]*>(.*?)</dd>`).exec(side)?.[1] ?? "").replace(/<span class="side-sub">.*?<\/span>/, ""));
  const nc = (v: string) => (v === "Not checked yet" ? "" : v);
  // The screenshot row, mounted: it reads every listed slot through fetchShot and leads with the first usable one.
  const row = await shown(createElement(ShotRow, { m, latest: activityOf(x) as never, name: x.page.name || x.id }), read);
  const lead = unescape(/<ul class="shot-row">.*?<img src="([^"]*)"/.exec(row)?.[1] ?? "") || null;
  return { inCharge: nc(dd("In charge")), builtOn: nc(dd("Built on")), flag: side.includes("Needs a rebuild"), shot: lead, logo: logoSrc(head) };
}

describe("R1 / item 10: every stored page shows the same values on its card, its Table row and its page", () => {
  it("has stored pages to check", () => expect(stored.length).toBeGreaterThanOrEqual(9));
  for (const x of stored) {
    it(x.id, async () => {
      const s = summaries.find((y) => y.id === x.id)!;
      const read = readerFor(x.id, pictureOf(s).slots);
      const card = await cardShows(s, read);
      const row = rowShows(s);
      const page = await pageShows(x, read);
      // In charge and Built on, as each view renders them.
      expect(card.inCharge).toBe(page.inCharge);
      expect(row.inCharge).toBe(page.inCharge);
      expect(card.builtOn).toBe(page.builtOn);
      expect(row.builtOn).toBe(page.builtOn);
      // The flag: the card's chip, the row's chip and the chip in the page's side column.
      expect(card.flag).toBe(page.flag);
      expect(row.flag).toBe(page.flag);
      expect(page.flag).toBe(needsRebuildOf(s));
      // The picture: the card's screenshot is the one the page's screenshot row leads with; without one, the card's
      // logo tile. The logo is the same image on the card, in the row and in the page header.
      expect(card.shot).toBe(page.shot);
      if (!card.shot) expect(card.tile).toBe(page.logo);
      expect(card.logo).toBe(page.logo);
      expect(row.logo).toBe(page.logo);
      expect(page.logo).toBe(logoOf(x.id));
    });
  }
  it("a stored page whose usable screenshot is listed fourth shows it on the card and leads its page", async () => {
    const x = stored.find((y) => (y.page.screenshots?.length ?? 0) >= 4)!;
    const s = summaryOf(x);
    const slots = pictureOf(s).slots;
    expect(slots.length).toBeGreaterThanOrEqual(4);
    const read = readerFor(x.id, slots);
    expect((await cardShows(s, read)).shot).toBe(`data:image/png;base64,shot-${x.id}-${slots[slots.length - 1]}`);
    expect((await pageShows(x, read)).shot).toBe(`data:image/png;base64,shot-${x.id}-${slots[slots.length - 1]}`);
    // No usable capture at all: the card shows the logo tile and the page no screenshot.
    const none = async () => ({ url: "data:image/png;base64,x", width: 1, height: 1 });
    const card = await cardShows(s, none);
    expect(card.shot).toBeNull();
    expect(card.tile).toBe(logoOf(x.id));
    expect((await pageShows(x, none)).shot).toBeNull();
  });
  it("Needs a rebuild: the chip count equals the filter's number, and a complete page is never flagged", () => {
    const flagged = summaries.filter((s) => rowShows(s).flag).length;
    expect(flagged).toBe(summaries.filter(needsRebuildOf).length);
    for (const x of stored) if (x.page.answers?.what_it_does && x.page.answers.who_controls_it && x.page.answers.built_on) expect(needsRebuildOf(summaryOf(x))).toBe(false);
  });
  it("item 5: a digest taken before glance.answered is not reused, and the flag follows the actual answers", () => {
    const old = { type: "digest", v: 9, id: "old.example", hasPage: true, glance: { controlled: "A wallet", builtOn: "Ethereum" } };
    const cur = { type: "digest", v: 9, id: "new.example", hasPage: true, glance: { answered: ["who_controls_it", "built_on"], controlled: "A wallet", builtOn: "Ethereum" } };
    const { digests } = splitDigests([old, cur]);
    expect(digests.has("old.example")).toBe(false);
    expect(digests.has("new.example")).toBe(true);
    expect(answeredOf(old.glance as never)).toBeNull();
    expect(needsRebuildOf({ hasPage: true, glance: { answered: ["who_controls_it", "built_on"], controlled: "A wallet", builtOn: "Ethereum" } } as never)).toBe(true);
    expect(needsRebuildOf({ hasPage: true, glance: { answered: ["what_it_does", "who_controls_it", "built_on"] } } as never)).toBe(false);
  });
  it("item 6: changeme's Table row names what its page's side column names", async () => {
    const x = stored.find((y) => y.id === "changeme.imd.site");
    if (!x) return;
    const page = await pageShows(x, async () => ({ url: null }));
    expect(rowShows(summaryOf(x)).builtOn).not.toBe("");
    expect(rowShows(summaryOf(x)).builtOn).toBe(page.builtOn);
    expect((await cardShows(summaryOf(x), async () => ({ url: null }))).builtOn).toBe(page.builtOn);
  });
  it("R1: each Built on name is the name of the box its built_on edge reaches on the map", () => {
    const map = layoutMap(graph, new Set(LINK_TYPES));
    const nameOfBox = new Map(map.boxes.map((b) => [b.key, b.name]));
    let checked = 0;
    for (const s of summaries) {
      const names = appFacts(s, graph).builtOn;
      const self = map.boxes.find((b) => b.subject === s.id);
      if (!self) continue;
      const reached = map.edges.filter((e) => e.type === "built_on" && e.from === self.key).map((e) => nameOfBox.get(e.to));
      for (const n of reached) expect(names).toContain(n);
      checked += reached.length;
      // The page's own graph, in any order, gives the same names.
      expect(appFacts(s, [...graph].reverse()).builtOn).toEqual(names);
    }
    expect(checked).toBeGreaterThan(0);
    // fivewords and changeme point at the same Intake contract: one name for it on both, as on the map's one box.
    const intake = "eip155:1:0xa43e6f75ee006411f79ac1c84120606c2330de82";
    const box = map.boxes.filter((b) => b.id === intake);
    expect(box.length).toBe(1);
    for (const id of ["changeme.imd.site", "fivewords.imd.site"]) {
      const s = summaries.find((y) => y.id === id);
      if (s) expect(appFacts(s, graph).builtOn).toContain(box[0]!.name);
    }
  });
  it("no view formats these values itself", () => {
    const home = readFileSync("src/HomeViews.tsx", "utf8");
    const side = readFileSync("src/ProductPage.tsx", "utf8");
    for (const src of [home, side]) {
      expect(src).not.toMatch(/glance\?\.controlledShort|glance\?\.builtOnShort|shortAnswer\(who\)/);
    }
    expect(readFileSync("src/Home.tsx", "utf8")).toContain("all.filter(needsRebuildOf).length");
  });
});

describe("item 2: the first usable screenshot is chosen from any position", () => {
  const tall = { url: "data:a", width: 1280, height: 4000 };
  it("picks the fourth when only the fourth is usable", async () => {
    const reads: Record<number, { url: string | null; width?: number; height?: number } | Error> = { 1: tall, 2: { url: null }, 3: new Error("hash mismatch"), 4: { url: "data:d", width: 1280, height: 800 } };
    const r = await readFirstUsable([1, 2, 3, 4], async (slot) => {
      const v = reads[slot]!;
      if (v instanceof Error) throw v;
      return v;
    });
    expect(r?.slot).toBe(4);
    expect(firstUsable([{ slot: 2, ...tall }, { slot: 3, url: "data:c", width: 1280, height: 720 }])?.slot).toBe(3);
    expect(await readFirstUsable([1], async () => tall)).toBeNull();
  });
});

describe("item 3: a Quick page file that parses but holds no page", () => {
  it("is broken page data, like the same bytes in a Deep write-up", () => {
    expect(() => readQuickPage("{}", "example.com")).toThrow(PAGE_BROKEN);
    expect(() => readQuickPage("{", "example.com")).toThrow(PAGE_BROKEN);
    expect(() => readQuickPage('{"subject":{"name":""}}', "example.com")).toThrow(PAGE_BROKEN);
    const ok = stored.find((y) => y.latest.req.kind === "add")!;
    expect(readQuickPage(JSON.stringify({ subject: { name: ok.page.name } }), ok.id).name).toBe(ok.page.name);
    const failed = { req: { action: ACTIONS.research, kind: "add" }, page: null, sourcesError: PAGE_BROKEN } as never;
    expect(isFailedPage(failed)).toBe(true);
    expect(readFileSync("src/useActivity.ts", "utf8")).toContain("page = readQuickPage(f.text, req.subject);");
  });
});

describe("item 3: a single-job page that cannot be repaired", () => {
  it("is a failed page like a Deep one, with the same line", () => {
    const single = { req: { action: ACTIONS.research, kind: "add" }, page: null, sourcesError: PAGE_BROKEN } as never;
    expect(isFailedPage(single)).toBe(true);
    const list = readFileSync("src/ActivityList.tsx", "utf8");
    expect(list).toContain("{a.sourcesError === PAGE_BROKEN && isFailedPage(a) ? (");
    expect(readFileSync("src/useActivity.ts", "utf8")).toContain("reportHash ?? fileHash ?? null");
  });
});

describe("item 8: Latest activity reads in windows of at most 2,000 blocks", () => {
  const T = "eip155:1:0x00000000000c2e074ec69a0dfb2997ba6c7d2e1e";
  const e: ActivityEvent = parseActivity([{ contract: T, event: "Ping(address indexed who)", text: "{who} pinged", line: "" }], new Set([T]), new Set())[0]!;
  it("stops after 20 requests, newest window first, never wider than 2,000 blocks", async () => {
    const windows: [number, number][] = [];
    const rpc = async (_c: number, m: string, p: unknown[]) => {
      if (m === "eth_blockNumber") return "0x" + (5_000_000).toString(16);
      const q = p[0] as { fromBlock: string; toBlock: string };
      windows.push([Number(q.fromBlock), Number(q.toBlock)]);
      return [];
    };
    const r = await scanActivity([e], null, rpc);
    expect(r.requests).toBe(ACTIVITY_MAX_REQUESTS);
    expect(windows.length).toBe(19);
    expect(windows[0]![1]).toBe(5_000_000);
    for (const [i, [from, to]] of windows.entries()) {
      expect(to - from + 1).toBeLessThanOrEqual(ACTIVITY_CHUNK);
      if (i) expect(to).toBe(windows[i - 1]![0] - 1);
    }
  });
  it("stops at the page's start_block", async () => {
    let n = 0;
    const rpc = async (_c: number, m: string) => (m === "eth_blockNumber" ? "0x" + (10_000).toString(16) : (n++, []));
    const r = await scanActivity([e], 5_000, rpc);
    expect(r.reachedStart).toBe(true);
    expect(n).toBe(3);
  });
  it("survives a refusing node: each public node is tried in turn", async () => {
    const seen: string[] = [];
    const fetchMock = vi.fn(async (url: string, init: { body: string }) => {
      seen.push(url);
      if (url.includes("publicnode")) throw new TypeError("Failed to fetch");
      if (url.includes("tenderly")) return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { message: "query exceeds max results" } }));
      const body = JSON.parse(init.body);
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: body.method === "eth_blockNumber" ? "0x3e8" : [] }));
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const r = await scanActivity([e], 0, publicRpc);
      expect(r.rows).toEqual([]);
      expect(r.error).toBeNull();
      expect(seen.some((u) => u.includes("mevblocker"))).toBe(true);
      expect(r.requests).toBeLessThanOrEqual(ACTIVITY_MAX_REQUESTS);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("tries every configured Ethereum node: only the sixth can read the window", async () => {
    const nodes = activityRpcs(1);
    expect(nodes.length).toBeGreaterThanOrEqual(6);
    const last = nodes[nodes.length - 1]!;
    const posts: { url: string; method: string }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      posts.push({ url, method: body.method });
      if (url !== last) return new Response("Forbidden", { status: 403 });
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: body.method === "eth_blockNumber" ? "0x1388" : [] }));
    }));
    try {
      const r = await scanActivity([e], 5_000, publicRpc, 1);
      expect(r.error).toBeNull();
      expect(r.reachedStart).toBe(true);
      const heads = posts.filter((p) => p.method === "eth_blockNumber");
      expect(heads.map((p) => p.url)).toEqual(nodes);
      // The node that answered is asked first for the logs: one read of the one block from start_block to the head.
      expect(posts.filter((p) => p.method === "eth_getLogs").map((p) => p.url)).toEqual([last]);
      expect(r.requests).toBe(nodes.length + 1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("keeps a node's range limit when the other nodes fail (403, 525, a timeout) and reads that window again on it", async () => {
    // The refusal sequence the review saw on changeme at Ethereum head 26,566,828: the first two windows read, then the
    // third refused by every node, only dRPC naming its limit (100 blocks) in an HTTP 400 body.
    const head = 26_566_828;
    const sel = toEventSelector("event Ping(address indexed who)");
    const T_ADDR = T.split(":").pop()!;
    const hit = head - 4_000 - 50;
    const log = { address: T_ADDR, topics: [sel, "0x" + "0".repeat(24) + "11".repeat(20)], data: "0x", blockNumber: "0x" + hit.toString(16), transactionHash: "0x" + "ab".repeat(32), logIndex: "0x0" };
    const calls: { url: string; from: number; to: number }[] = [];
    const prev = ACTIVITY_TIMEOUT.ms;
    ACTIVITY_TIMEOUT.ms = 30;
    const ok = (result: unknown) => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body: string; signal: AbortSignal }) => {
      const body = JSON.parse(init.body);
      if (Array.isArray(body)) return new Response(JSON.stringify(body.map((x: { id: number }) => ({ jsonrpc: "2.0", id: x.id, result: { timestamp: "0x6700000" } }))));
      if (body.method === "eth_blockNumber") return ok("0x" + head.toString(16));
      const from = Number(body.params[0].fromBlock);
      const to = Number(body.params[0].toBlock);
      calls.push({ url, from, to });
      // Only the third 2,000-block window is refused (0x195493d–0x195510c in the review); narrower reads of it are not.
      const third = to === head - 4_000 && from === head - 5_999;
      if (!third) return ok(from <= hit && hit <= to ? [log] : []);
      if (url.includes("publicnode") || url.includes("tenderly")) return new Response("Forbidden", { status: 403 });
      if (url.includes("llamarpc")) return new Response("", { status: 525 });
      if (url.includes("drpc")) {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: 35, message: "ranges over 100 blocks are not supported on freemium tier" } }), { status: 400 });
      }
      // mevblocker and 1rpc stall: the per-node timeout moves on.
      return new Promise<Response>((_, rej) => init.signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))));
    }));
    try {
      const r = await scanActivity([e], 0, publicRpc, 1);
      expect(r.error).toBeNull();
      expect(r.rows.map((x) => x.block)).toContain(hit);
      expect(r.requests).toBeLessThanOrEqual(ACTIVITY_MAX_REQUESTS);
      // The refused window was read again at the 100 blocks dRPC named (by the first node that serves it), and the
      // reader went back to 2,000-block windows.
      const retry = calls.find((c) => c.to === head - 4_000 && c.to - c.from + 1 === 100);
      expect(retry).toBeTruthy();
      expect(retry!.to).toBe(head - 4_000);
      const later = calls.filter((c) => c.to < retry!.from);
      expect(later.length).toBeGreaterThan(0);
      expect(later.some((c) => c.to - c.from + 1 === ACTIVITY_CHUNK)).toBe(true);
      for (const c of calls) expect(c.to - c.from + 1).toBeLessThanOrEqual(ACTIVITY_CHUNK);
      expect(activityRpcs(1)).toContain("https://rpc.mevblocker.io");
    } finally {
      ACTIVITY_TIMEOUT.ms = prev;
      vi.unstubAllGlobals();
    }
  });
  it("a partly read result never shows the node's error, only the chain and Try again", () => {
    const pp = readFileSync("src/ProductPage.tsx", "utf8");
    expect(pp).not.toContain("{state.error}");
  });
  it("when every node fails, the page says a plain line with Try again, never the raw error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }));
    try {
      await expect(scanActivity([e], null, publicRpc)).rejects.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
    const pp = readFileSync("src/ProductPage.tsx", "utf8");
    expect(ACTIVITY_FAILED).toBe("Could not load activity right now.");
    expect(pp).toContain("{ACTIVITY_FAILED}");
    expect(pp).not.toContain("The public RPC did not answer");
  });
});
