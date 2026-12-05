/** Revision 47: one complete research run, pictures as their own job, Home alignment. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { deepObjective, rebuildObjective, DEEP_TEMPLATE, readDeepObjective, DEEP_DELIVERY_R46 } from "../src/bodies";
import { ORDER_LIMITS, ACTIONS } from "../src/config";
import { changesBody, lineTarget } from "../src/changes";
import { shapeOf } from "../src/counts";
import { parsePage } from "../src/page";
import { rebuildAsk } from "../src/App";
import { PICTURES } from "../src/requests";
import { refFromId } from "../src/subject";
import {
  newestPictures,
  parsablePageJson,
  parseDependsOn,
  parseHistory,
  parseHowToUse,
  parsePictures,
  picturesBody,
  picturesObjective,
  repairPageJson,
  dependsOnLabel,
  PAGE_BROKEN,
} from "../src/research";
import { builtOnNamesOf } from "../src/HomeViews";

const SUBJECT = `${"a".repeat(47)}.${"b".repeat(30)}.compute.amazonaws.com`;
const ref = refFromId(SUBJECT);
const empty = { files: [], answers: [] };

describe("every objective stays under its limit for a 100-character subject", () => {
  it("the subject is 100 characters", () => expect(SUBJECT.length).toBe(100));
  it("Deep (goal, 3,000) and the site's 2,800 budget", () => {
    const o = deepObjective(empty, ref, [], 0, { first: true });
    expect(o.length).toBeLessThanOrEqual(2800);
    expect(o.length).toBeLessThanOrEqual(ORDER_LIMITS[ACTIONS.goal]!.max);
    const a = rebuildAsk(empty, ref, false, [], 0, [], true);
    expect(String(a.body.objective).length).toBeLessThanOrEqual(2800);
    expect(a.warning).toBeUndefined();
  });
  it("Quick first page and rebuild (job, 8,000)", () => {
    for (const first of [true, false]) expect(rebuildObjective(empty, ref, [], 0, { first }).length).toBeLessThanOrEqual(ORDER_LIMITS[ACTIONS.research]!.max);
  });
  it("changes (job, 8,000)", () => {
    const b = changesBody([{ id: "c1", type: "context", target: lineTarget("L1", "x"), note: "Check it.", links: [] }], empty, [], ref, (id) => `F1:${id}`);
    expect(b.objective.length).toBeLessThanOrEqual(ORDER_LIMITS[ACTIONS.research]!.max);
  });
  it("pictures (job, 8,000)", () => {
    expect(picturesObjective(SUBJECT).length).toBeLessThanOrEqual(ORDER_LIMITS[ACTIONS.research]!.max);
  });
});

describe("A1: the Deep objective asks for the report only", () => {
  it("has no picture sentence, and still reads back older Deep objectives", () => {
    expect(DEEP_TEMPLATE).not.toMatch(/screenshot|PNG|logo/i);
    const cur = deepObjective(empty, refFromId("imd.fun"), [], 0, { first: true });
    expect(readDeepObjective(cur)?.subject).toBe("imd.fun");
    const old = cur.split("\n").slice(0, 3).concat(DEEP_DELIVERY_R46).join("\n");
    expect(readDeepObjective(old)?.subject).toBe("imd.fun");
  });
});

describe("A2: the new instruction sentences", () => {
  const t = readFileSync("templates/instructions/rebuild.txt", "utf8");
  it("contains every sentence the brief adds, before the JSON keys line", () => {
    const keysAt = t.indexOf("JSON keys: ");
    for (const s of [
      "how_to_use: needs (the wallet, token and chain a person must have), steps (at most six short steps) and costs (what each step costs), each with lines.",
      "who_controls_it also has depends_on: for each thing the subject cannot work without, its id, who can change it, and what they can change, in one sentence with lines. An app nobody can change may still depend on something one wallet controls; say so.",
      "history: dated entries for launch and major changes, newest first, at most eight.",
      "If the subject is a site on imd.site, first find the swarm job that built it on explorer.imd.fun (its Sites list, or the job linked from the site itself). Use that job's source repository, contract addresses, audit findings and paying wallet as sources, and name the job in the sources list.",
      "Size. The whole write-up stays under 56,000 bytes. If it would be longer, shorten in this order: proof text, history, activity beyond five events, numbers. Never cut answers, things or links.",
      "The page JSON must parse. Inside JSON strings write plain addresses only, never markdown links. Parse the JSON once before finishing and fix it if it fails.",
    ]) {
      expect(t).toContain(s);
      expect(t.indexOf(s)).toBeLessThan(keysAt);
    }
    expect(t.slice(keysAt)).toContain("how_to_use{needs[{text,lines[]}],steps[{text,lines[]}],costs[{text,lines[]}]}, history[{date,text,lines[]}]");
  });
});

describe("A3: how_to_use, depends_on and history", () => {
  const ids = new Set(["L1", "L2"]);
  it("parses each, and leaves them out when absent", () => {
    const how = parseHowToUse({ needs: [{ text: "An Ethereum wallet with IMD", lines: ["L1"] }], steps: Array.from({ length: 8 }, (_, i) => ({ text: `Step ${i + 1}`, lines: [] })), costs: "0.5 IMD per job" }, ids);
    expect(how?.steps.length).toBe(6);
    expect(how?.costs[0]?.text).toBe("0.5 IMD per job");
    expect(parseHowToUse(undefined)).toBe(null);
    const dep = parseDependsOn({ who_controls_it: { text: "Nobody.", depends_on: [{ id: "eip155:1:0xa43e6f75ee006411f79ac1c84120606c2330de82", who: "one wallet", text: "One wallet can change the Intake's prices.", lines: ["L2", "L9"] }] } }, ids);
    expect(dep[0]?.lines).toEqual(["L2"]);
    expect(dependsOnLabel(dep[0]!, [{ id: "eip155:1:0xa43e6f75ee006411f79ac1c84120606c2330de82", name: "IMD Intake" }])).toBe("IMD Intake (one wallet)");
    const h = parseHistory([{ date: "2026-01-02", text: "Launch" }, { date: "2026-11-24", text: "v2" }, { date: "soon", text: "x" }]);
    expect(h.map((x) => x.text)).toEqual(["v2", "Launch"]);
  });
  it("a page without them parses with none of them", () => {
    const p = parsePage(JSON.stringify({ found: true, subject: { name: "X" }, lines: [] }));
    expect(p.howToUse).toBeUndefined();
    expect(p.dependsOn).toBeUndefined();
    expect(p.history).toBeUndefined();
  });
});

describe("A4: one repair of broken page JSON", () => {
  it("turns a markdown link inside a JSON string into its plain address", () => {
    const broken = '{"found":true,"subject":{"name":"IMD","one_line":"Pays [0xa43e6f75ee006411f79ac1c84120606c2330de82](https://etherscan.io/address/0xa43e6f75ee006411f79ac1c84120606c2330de82 "Intake") per job"},"lines":[]}';
    expect(() => JSON.parse(broken)).toThrow();
    const r = parsablePageJson(broken);
    expect(r.repaired).toBe(true);
    expect((r.value as { subject: { one_line: string } }).subject.one_line).toBe("Pays 0xa43e6f75ee006411f79ac1c84120606c2330de82 per job");
    expect(parsePage(broken).oneLine).toContain("0xa43e6f75ee006411f79ac1c84120606c2330de82");
    expect(repairPageJson('"see [docs](https://imd.fun/docs)"')).toBe('"see https://imd.fun/docs"');
  });
  it("still broken after the repair: says so", () => {
    expect(() => parsablePageJson('{"found": true,')).toThrow(PAGE_BROKEN);
    expect(PAGE_BROKEN).toBe("the research came back but its page data is broken. nothing was shown.");
  });
});

describe("B: pictures as their own small job", () => {
  const sha = (n: number) => n.toString(16).padStart(64, "0");
  it("is the single-job request limited to pictures, read back by the job check", () => {
    const b = picturesBody("imd.fun");
    expect(PICTURES.action).toBe(ACTIONS.research);
    expect(b.tag).toEqual({ app: "rec-test-1", kind: "pictures", subject: "imd.fun" });
    expect(b.outputs.map((o) => o.path)).toEqual(["artifacts/pictures.json", "artifacts/logo.png", "artifacts/shot-1.png", "artifacts/shot-2.png", "artifacts/shot-3.png", "artifacts/shot-4.png"]);
    expect(b.objective).toContain("1280 by 960 pixels, no wallet connected");
    expect(b.objective).toContain("Never generate, draw, edit or invent an image");
    expect(b.objective).toContain("if a page cannot be captured, say so in notes");
    expect(shapeOf({ subject: "imd.fun", kind: "pictures", bodyJson: b }).ok).toBe(true);
    expect(shapeOf({ subject: "zora.co", kind: "pictures", bodyJson: b }).ok).toBe(false);
  });
  it("reads only screenshots and a logo listed with their sha256", () => {
    const r = parsePictures(JSON.stringify({ screenshots: [{ file: "artifacts/shot-1.png", sha256: sha(1), caption: "Home", url: "https://imd.fun/" }, { file: "artifacts/shot-2.png", caption: "no hash" }], logo: { file: "artifacts/logo.png", sha256: sha(9) } }));
    expect(r.screenshots.map((s) => s.slot)).toEqual([1]);
    expect(r.logo?.sha256).toBe(sha(9));
  });
  it("a pictures result is kept after a newer research result", () => {
    const pics = parsePictures(JSON.stringify({ screenshots: [{ file: "artifacts/shot-1.png", sha256: sha(1) }] }));
    const items = [
      { req: { kind: "add", subject: "imd.fun", blockNumber: 10n }, state: "completed" },
      { req: { kind: "pictures", subject: "imd.fun", blockNumber: 20n }, state: "completed", pictures: pics },
      { req: { kind: "deep", subject: "imd.fun", blockNumber: 30n }, state: "completed" },
      { req: { kind: "add", subject: "imd.fun", blockNumber: 40n }, state: "completed" },
    ];
    expect(newestPictures(items, "imd.fun")?.req.blockNumber).toBe(20n);
    const newer = [...items, { req: { kind: "pictures", subject: "imd.fun", blockNumber: 50n }, state: "completed", pictures: pics }];
    expect(newestPictures(newer, "imd.fun")?.req.blockNumber).toBe(50n);
    // A pictures job that gave nothing usable never hides the last good one.
    const emptyPics = [...items, { req: { kind: "pictures", subject: "imd.fun", blockNumber: 60n }, state: "completed", pictures: { screenshots: [], logo: null, notes: "could not capture" } }];
    expect(newestPictures(emptyPics, "imd.fun")?.req.blockNumber).toBe(20n);
  });
});

describe("C11: Built on shows names only", () => {
  it("splits the short answer into names", () => {
    expect(builtOnNamesOf("Ethereum and IMD")).toEqual(["Ethereum", "IMD"]);
    expect(builtOnNamesOf("Base, Zora, IPFS and ENS")).toEqual(["Base", "Zora", "IPFS", "ENS"]);
    expect(builtOnNamesOf(undefined)).toEqual([]);
  });
});
