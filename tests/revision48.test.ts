/** Revision 48: the reviewer's findings on revision 47. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { deepObjective, deepBody, rebuildObjective, readDeepObjective, QUICK_FILES_CLAUSE, DEEP_TEMPLATE } from "../src/bodies";
import { shapeOf } from "../src/counts";
import { INSTRUCTIONS } from "../src/instructions";
import { askSentence } from "../src/App";
import { ACTIONS } from "../src/config";
import { picturesOfferOf, type PicturesResult } from "../src/research";
import { refFromId } from "../src/subject";

const SUBJECT = `${"a".repeat(47)}.${"b".repeat(30)}.compute.amazonaws.com`;
const empty = { files: [], answers: [] };

describe("2df94468: a Deep objective has one delivery directive and asks for no files", () => {
  const o = deepObjective(empty, refFromId(SUBJECT), [], 0, { first: true });
  it("names no artifacts file and keeps the write-up-only line", () => {
    expect(o).not.toContain("artifacts/");
    expect(o).not.toContain(QUICK_FILES_CLAUSE);
    expect(o).toContain("Whatever else: every line cites a source;");
    expect(o.split("\n")[3]).toBe("Paste the page JSON in full in the write-up between a line BEGIN PAGE JSON and a line END PAGE JSON. You hand back only the write-up, never files.");
    expect(o.length).toBe(1327);
  });
  it("a Quick page objective still names its six files", () => {
    expect(rebuildObjective(empty, refFromId(SUBJECT), [], 0, { first: true })).toContain(`Whatever else: ${QUICK_FILES_CLAUSE}`);
  });
  it("the gate accepts the new shape and the prior shape (completed Deep requests on chain)", () => {
    const b = deepBody(empty, refFromId("uniswap.org"), [], 0, { first: true });
    expect(shapeOf({ subject: "uniswap.org", kind: "deep", bodyJson: b }).ok).toBe(true);
    const prior = DEEP_TEMPLATE.replace("<SUBJECT>", "uniswap.org").replace("<PAGE>", rebuildObjective(empty, refFromId("uniswap.org"), [], 0, { first: true }));
    expect(prior).toContain(QUICK_FILES_CLAUSE);
    expect(readDeepObjective(prior)).not.toBeNull();
    expect(shapeOf({ subject: "uniswap.org", kind: "deep", bodyJson: { objective: prior } }).ok).toBe(true);
  });
  it("the current instruction file makes the file and capture directions Quick-only, keeping every earlier sentence", () => {
    const cur = readFileSync(`public/instructions/${INSTRUCTIONS.rebuild.file}`, "utf8");
    const prev = readFileSync("public/instructions/rebuild-17570ef64f7b.txt", "utf8");
    expect(cur).toContain("apply only to a Quick job");
    for (const para of prev.split("\n\n")) expect(cur).toContain(para.trim());
  });
});

type Item = { req: { kind: string; subject: string; blockNumber: bigint; logIndex?: number; transactionHash: string }; state: string; page?: unknown; pictures?: PicturesResult | null };
const item = (kind: string, block: number, hash: string, extra: Partial<Item> = {}): Item => ({ req: { kind, subject: "s.com", blockNumber: BigInt(block), transactionHash: hash }, state: "completed", ...extra });
const isDeep = (a: Item) => a.req.kind === "deep";

describe("e093d310: the tray offers pictures for the newest Deep result from this browser", () => {
  const deep10 = item("deep", 10, "0xa", { page: {} });
  const pics20 = item("pictures", 20, "0xp", { pictures: { screenshots: [{ file: "artifacts/shot-1.png" }], logo: null, notes: "" } as unknown as PicturesResult });
  const deep30 = item("deep", 30, "0xb", { page: {} });
  it("newest-first or oldest-first, both Deep hashes sent here: the +30 result is offered", () => {
    const mine = new Set(["0xa", "0xb"]);
    expect(picturesOfferOf([deep30, pics20, deep10], "s.com", isDeep, mine)).toBe(deep30);
    expect(picturesOfferOf([deep10, pics20, deep30], "s.com", isDeep, mine)).toBe(deep30);
  });
  it("only the older Deep result sent here, pictures after it: nothing to offer", () => {
    expect(picturesOfferOf([deep30, pics20, deep10], "s.com", isDeep, new Set(["0xa"]))).toBeNull();
  });
  it("a running pictures job hides the offer", () => {
    expect(picturesOfferOf([deep30, item("pictures", 40, "0xq", { state: "pending" })], "s.com", isDeep, new Set(["0xb"]))).toBeNull();
  });
});

describe("013ddad7: the pictures dialog describes the pictures job", () => {
  it("says screenshots and logo, not a rebuild", () => {
    expect(askSentence({ action: ACTIONS.research, kind: "pictures", subject: "review-1.com", rebuild: false, body: {}, title: "Add pictures of review-1.com" })).toBe("The swarm takes up to four screenshots and collects the app’s logo.");
  });
});

describe("source checks for the layout findings", () => {
  const home = readFileSync("src/Home.tsx", "utf8");
  const css = readFileSync("src/styles.css", "utf8");
  it("31e4fd77: Recently updated comes after the Apps list", () => {
    expect(home.indexOf('aria-labelledby="recent-title"')).toBeGreaterThan(home.indexOf('className="home-list home-sec"'));
  });
  it("757d844b: the chip strip contains its hidden label", () => expect(css).toContain(".cat-chips { position: relative; }"));
  it("db84b2a1: the App heading starts at the text edge", () => expect(css).toContain(".apps-tbl th.app-col { padding-inline-start: calc(14px + 52px); }"));
  it("82d49ca3: the sent toast is no longer lifted by the tray", () => expect(css).not.toContain("body.has-tray .send-bar"));
  it("75a0b51a: Activity shows the exact broken-page words", () => expect(readFileSync("src/ActivityList.tsx", "utf8")).toContain("{PAGE_BROKEN}"));
});
