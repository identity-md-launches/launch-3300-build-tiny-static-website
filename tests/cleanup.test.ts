/**
 * Clean-up pass (rule R1, items 2, 3, 5, 6, 8 and 10). tests/fixtures/pages.json holds every stored page: the page each
 * subject on the record shows, as the site reads it (written with the site's own reader on 2026-12-05; nine subjects).
 */
import "./legacy-gate";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { appFacts, factsSourceOfPage, firstUsable, needsRebuildOf, pictureOf, readFirstUsable } from "../src/facts";
import { AppRow, GraphNamesContext, RecentCard } from "../src/HomeViews";
import { cardOf, graphPages, type RecordModel, type SubjectSummary } from "../src/model";
import type { Page } from "../src/page";
import { ACTIVITY_CHUNK, ACTIVITY_FAILED, ACTIVITY_MAX_REQUESTS, parseActivity, publicRpc, scanActivity, type ActivityEvent } from "../src/product";
import { SideColumn } from "../src/ProductPage";
import { PAGE_BROKEN } from "../src/research";
import { ACTIONS } from "../src/config";
import { isFailedPage } from "../src/useActivity";

interface Stored {
  id: string;
  latest: { req: { kind: string; requestId: string } };
  pics?: { req: { kind: string; requestId: string }; pictures: never };
  page: Page;
}
const stored = JSON.parse(readFileSync("tests/fixtures/pages.json", "utf8")) as Stored[];

/** A Home summary of a stored page, as subjectSummaries builds it from the page's digest (cardOf). */
const summaryOf = (x: Stored): SubjectSummary => ({ id: x.id, name: x.page.name || x.id, oneLine: x.page.oneLine, hasPage: true, logo: null, ...cardOf(x.page, x.latest as never, x.pics as never) }) as unknown as SubjectSummary;
const summaries = stored.map(summaryOf);
const graph = graphPages(summaries);

const unescape = (h: string) => h.replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const text = (h: string) => unescape(h.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
const inCtx = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(GraphNamesContext.Provider, { value: graph }, el));

function cardShows(s: SubjectSummary) {
  const h = inCtx(createElement(RecentCard, { s, items: null }));
  const charge = /<p class="rcard-charge">(.*?)<\/p>/.exec(h)?.[1];
  return { inCharge: charge ? text(charge).replace(/^In charge: /, "") : "", flag: h.includes("Needs a rebuild") };
}
function rowShows(s: SubjectSummary) {
  const h = inCtx(createElement("table", null, createElement("tbody", null, createElement(AppRow, { s, used: 0 }))));
  const cells = [...h.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((m) => text(m[1]!));
  const dash = (v: string) => (v === "–" ? "" : v);
  return { inCharge: dash(cells[1]!), builtOn: dash(cells[2]!), flag: h.includes("Needs a rebuild") };
}
function sideShows(x: Stored) {
  const me = graph.find((p) => p.id === x.id) ?? null;
  const m = { subject: { id: x.id }, sections: [] } as unknown as RecordModel;
  const h = renderToStaticMarkup(createElement(SideColumn, { m, page: x.page, name: x.page.name || x.id, me, graph }));
  const dd = (k: string) => text((new RegExp(`<dt>${k}</dt><dd[^>]*>(.*?)</dd>`).exec(h)?.[1] ?? "").replace(/<span class="side-sub">.*?<\/span>/, ""));
  const nc = (v: string) => (v === "Not checked yet" ? "" : v);
  return { inCharge: nc(dd("In charge")), builtOn: nc(dd("Built on")) };
}

describe("R1 / item 10: every stored page shows the same values on its card, its Table row and its side column", () => {
  it("has stored pages to check", () => expect(stored.length).toBeGreaterThanOrEqual(9));
  for (const x of stored) {
    it(x.id, () => {
      const s = summaries.find((y) => y.id === x.id)!;
      const card = cardShows(s);
      const row = rowShows(s);
      const side = sideShows(x);
      const cardFacts = appFacts(s, graph);
      const sideFacts = appFacts(factsSourceOfPage(x.id, x.page, cardOf(x.page, x.latest as never, x.pics as never), null), graph);
      // In charge and Built on, as each view renders them.
      expect(row.inCharge).toBe(side.inCharge);
      if (card.inCharge || side.inCharge) expect(card.inCharge).toBe(side.inCharge);
      expect(row.builtOn).toBe(side.builtOn);
      // The flag: the card's chip, the row's chip and the page's own value.
      expect(card.flag).toBe(sideFacts.needsRebuild);
      expect(row.flag).toBe(sideFacts.needsRebuild);
      // The picture: the same slots in the same order and the same logo.
      expect(pictureOf(s)).toEqual(sideFacts.picture);
      expect(cardFacts).toEqual(sideFacts);
    });
  }
  it("Needs a rebuild: the chip count equals the filter's number, and a complete page is never flagged", () => {
    const flagged = summaries.filter((s) => rowShows(s).flag).length;
    expect(flagged).toBe(summaries.filter(needsRebuildOf).length);
    for (const x of stored) if (x.page.answers?.what_it_does && x.page.answers.who_controls_it && x.page.answers.built_on) expect(needsRebuildOf(summaryOf(x))).toBe(false);
  });
  it("item 6: changeme's Table row names what its page's side column names", () => {
    const x = stored.find((y) => y.id === "changeme.imd.site");
    if (!x) return;
    expect(rowShows(summaryOf(x)).builtOn).not.toBe("");
    expect(rowShows(summaryOf(x)).builtOn).toBe(sideShows(x).builtOn);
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
      if (url.includes("llamarpc")) return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { message: "query exceeds max results" } }));
      const body = JSON.parse(init.body);
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: body.method === "eth_blockNumber" ? "0x3e8" : [] }));
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const r = await scanActivity([e], 0, publicRpc);
      expect(r.rows).toEqual([]);
      expect(r.error).toBeNull();
      expect(seen.some((u) => u.includes("drpc"))).toBe(true);
      expect(r.requests).toBeLessThanOrEqual(ACTIVITY_MAX_REQUESTS);
    } finally {
      vi.unstubAllGlobals();
    }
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
