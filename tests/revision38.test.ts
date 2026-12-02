/** Revision 38: the explorer keys, ids, map layout, Used by, the Deep goal body, its gate and the goal reader. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CHECK_QUESTIONS, NOT_CHECKED, SAMPLE_PAGES, connectionRows, layoutMap, normalizeId, parseAnswers, parseChecklist, parseLinks, parseThings, usedBy, LINK_TYPES, oneLine } from "../src/graph";
import { deepBody, readDeepObjective, rebuildBody } from "../src/bodies";
import { shapeOf } from "../src/counts";
import { pageBlockOf, fetchGoalPage } from "../src/api";
import { routeOf } from "../src/route";
import { refFromId } from "../src/subject";
import { INSTRUCTIONS } from "../src/instructions";
import { DEEP } from "../src/requests";
import { ACTIONS } from "../src/config";
import { parsePage } from "../src/page";

const lines = new Set(["L1", "L2", "L3"]);

describe("explorer keys", () => {
  it("normalizes ids the way anyone else would", () => {
    expect(normalizeId("eip155:1:0xABCDEFabcdefABCDEFabcdefABCDEFabcdefABCD")).toBe("eip155:1:0xabcdefabcdefabcdefabcdefabcdefabcdefabcd");
    expect(normalizeId("EIP155:8453")).toBe("eip155:8453");
    expect(normalizeId("https://www.Uniswap.org/")).toBe("uniswap.org");
    expect(normalizeId("1:0x1111111111111111111111111111111111111111")).toBe("eip155:1:0x1111111111111111111111111111111111111111");
    expect(normalizeId("not an id")).toBeNull();
  });
  it("reads answers, keeping only lines the page has; 'Not checked yet.' has no lines", () => {
    const a = parseAnswers({ what_it_does: { text: "Swaps tokens.", lines: ["L1", "L9"] }, who_controls_it: { text: "Not checked yet.", lines: ["L2"] } }, lines)!;
    expect(a.what_it_does).toEqual({ text: "Swaps tokens.", lines: ["L1"] });
    expect(a.who_controls_it).toEqual({ text: NOT_CHECKED, lines: [] });
    expect(a.built_on).toBeUndefined();
    expect(parseAnswers(undefined, lines)).toBeNull();
  });
  it("always gives the five checklist questions in order", () => {
    const c = parseChecklist([{ q: "Who deployed it?", a: "A wallet.", lines: ["L3"] }], lines)!;
    expect(c.map((r) => r.q)).toEqual([...CHECK_QUESTIONS]);
    expect(c[3]).toEqual({ q: "Who deployed it?", a: "A wallet.", lines: ["L3"] });
    expect(c[0]!.a).toBe(NOT_CHECKED);
    expect(parseChecklist(undefined, lines)).toBeNull();
  });
  it("keeps only valid things and links resting on exactly one known line", () => {
    const things = parseThings([{ id: "eip155:1", kind: "chain", name: "Ethereum", what: "x" }, { id: "bad id", kind: "chain" }, { id: "eip155:1", kind: "chain" }, { id: "x.org", kind: "person" }]);
    expect(things.map((t) => t.id)).toEqual(["eip155:1"]);
    const links = parseLinks([{ from: "ex.org", type: "built_on", to: "eip155:1", line: "L1" }, { from: "ex.org", type: "used_by", to: "eip155:1", line: "L1" }, { from: "ex.org", type: "built_on", to: "eip155:5", line: "L1" }, { from: "ex.org", type: "paid_in", to: "eip155:1", line: "L7" }], things, "ex.org", lines);
    expect(links).toEqual([{ from: "ex.org", type: "built_on", to: "eip155:1", line: "L1" }]);
  });
  it("leaves the new parts off a page built before them", () => {
    const old = readFileSync("tests/fixtures/uniswap-page.json", "utf8");
    const p = parsePage(old, "uniswap.org");
    expect(p.answers).toBeUndefined();
    expect(p.checklist).toBeUndefined();
    expect(p.links).toBeUndefined();
  });
});

describe("map and used by", () => {
  const all = new Set(LINK_TYPES);
  it("lays out three sample subjects in three columns, each shared thing once", () => {
    const l = layoutMap(SAMPLE_PAGES, all);
    expect(l.boxes.filter((b) => b.col === 1).map((b) => b.name)).toEqual(["Example Lend", "Example NFT", "Example Swap"]);
    // Ethereum is pointed at by two subjects and appears once.
    expect(l.boxes.filter((b) => b.id === "eip155:1")).toHaveLength(1);
    expect(l.boxes.find((b) => b.name === "exswap.eth")!.col).toBe(0);
    // Example Lend has no who_controls_it: a dashed "not checked yet" box on the left.
    expect(l.boxes.some((b) => b.kind === "unknown" && b.col === 0)).toBe(true);
    // Stable: the same input gives the same positions.
    expect(layoutMap(SAMPLE_PAGES, all)).toEqual(l);
  });
  it("switching a type off removes its arrows", () => {
    const l = layoutMap(SAMPLE_PAGES, new Set(LINK_TYPES.filter((t) => t !== "built_on")));
    expect(l.edges.some((e) => e.type === "built_on")).toBe(false);
  });
  it("derives used by and the connection rows in order", () => {
    expect(usedBy("example-swap.org", SAMPLE_PAGES).map((p) => p.id)).toEqual(["example-lend.xyz"]);
    const rows = connectionRows(SAMPLE_PAGES[0]!, SAMPLE_PAGES);
    expect(rows.map((r) => r.title)).toEqual(["Built on", "Its tokens", "Can change it", "Paid in"]);
    expect(rows[1]!.entries[0]!.name).toBe("EXS");
  });
  it("cuts a card row to one line", () => {
    expect(oneLine("A shared wallet that needs three of five signers to change anything at all", 30)).toMatch(/…$/);
  });
  it("routes #/map, focus and sample", () => {
    expect(routeOf("#/map").map).toEqual({ focus: null, sample: false });
    expect(routeOf("#/map?focus=uniswap.org").map).toEqual({ focus: "uniswap.org", sample: false });
    expect(routeOf("#/map?sample").map!.sample).toBe(true);
  });
});

describe("deep research", () => {
  const subject = refFromId("uniswap.org");
  const prior = { files: [], answers: [] };
  it("sends {objective, maxItems: 10, maxEpisodes: 2} to goal.start@goal-start-1, no tag and no outputs", () => {
    const b = deepBody(prior, subject, [], 0, { first: true });
    expect(Object.keys(b).sort()).toEqual(["maxEpisodes", "maxItems", "objective"]);
    expect(b.maxItems).toBe(10);
    expect(b.maxEpisodes).toBe(2);
    expect(DEEP.action).toBe(ACTIONS.goal);
    expect(ACTIONS.goal).toBe("goal.start@goal-start-1");
    const first = b.objective.split("\n");
    expect(first[0]).toBe("Swarmpedia rec-test-1 add uniswap.org");
    expect(b.objective).toContain(INSTRUCTIONS.rebuild.sha256);
    expect(b.objective).toContain("BEGIN PAGE JSON");
    expect(b.objective).toContain("END PAGE JSON");
    expect(b.objective).toContain("artifacts/page.json");
  });
  it("its page objective is the standard one, and the gate accepts it like a job", () => {
    const b = deepBody(prior, subject, [], 0, { first: true });
    const std = rebuildBody(prior, subject, [], 0, { first: true });
    expect(readDeepObjective(b.objective)!.page).toBe(std.objective);
    expect(shapeOf({ subject: "uniswap.org", kind: "deep", bodyJson: b }).ok).toBe(true);
    expect(shapeOf({ subject: "zora.co", kind: "deep", bodyJson: b }).ok).toBe(false);
    const tampered = { ...b, objective: b.objective.replace("Research only", "Build a token") };
    expect(shapeOf({ subject: "uniswap.org", kind: "deep", bodyJson: tampered }).ok).toBe(false);
  });
  it("reads the page block from a write-up", () => {
    expect(pageBlockOf("# Write-up\nBEGIN PAGE JSON\n```json\n{\"found\":true}\n```\nEND PAGE JSON\n")).toBe('{"found":true}');
    expect(pageBlockOf("no block")).toBeNull();
  });
  it("reads a goal: page.json first, else the write-up; a goal with neither is not readable", async () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const report = "x\nBEGIN PAGE JSON\n{\"found\":true,\"subject\":{}}\nEND PAGE JSON\n";
    const h = await sha(report);
    const files: Record<string, string> = { [h]: report };
    const get = (async (url: string) => {
      if (url.endsWith("/result")) return new Response(JSON.stringify({ files: [{ name: "report", path: "artifacts/goal/writeup/report.md", hash: h }] }));
      const k = url.split("/").pop()!;
      return files[k] ? new Response(files[k]) : new Response("", { status: 404 });
    }) as typeof fetch;
    const got = await fetchGoalPage("ce2219b2-e3a6-4688-82ad-dc5aeb81a25a", get);
    expect(JSON.parse(got.text).found).toBe(true);
    const none = (async () => new Response(JSON.stringify({ files: [] }))) as typeof fetch;
    await expect(fetchGoalPage("b5ab4bb5-5139-4edf-ab56-44865c75cf41", none)).rejects.toThrow();
  });
});
