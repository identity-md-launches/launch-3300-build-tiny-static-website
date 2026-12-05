import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { agoText, fillText, goodFromChecklist, parseActivity, parseGoodToKnow, parseStartBlock, scanActivity, holesOf, type ActivityEvent } from "../src/product";
import { recentOf, sharedThings } from "../src/HomeViews";
import { firstParagraph, HOOD_ELSEWHERE } from "../src/Record";
import manifest from "../src/instructions.json";
import { HOME_HEADING, HOME_SUBTITLE } from "../src/config";
import { HEADER_PLACEHOLDER } from "../src/HeaderSearch";

const lines = new Set(["L1", "L2"]);
const T = "eip155:1:0x00000000000c2e074ec69a0dfb2997ba6c7d2e1e";

describe("revision 39: instructions", () => {
  // Revision 39's own file (revision 43's rebuild-56dbc22743c3.txt adds the short answers; tests/revision43.test.ts).
  const cur = readFileSync("public/instructions/rebuild-a6b7859dafbf.txt", "utf8");
  const prev = readFileSync("public/instructions/rebuild-d42da8567122.txt", "utf8");
  it("keeps every earlier sentence and adds the two rules before the JSON keys line", () => {
    const body = (t: string) => t.slice(0, t.indexOf("JSON keys: "));
    expect(body(cur).startsWith(body(prev))).toBe(true);
    expect(cur).toContain("Write good_to_know: three to five short sentences a friend would want to hear before using the app");
    expect(cur).toContain("Also write start_block: the block the main contract was deployed in.");
    expect(cur).toContain("good_to_know[{text,tone,lines[]}], activity[{contract,event,text,line}], start_block");
    expect(manifest.rebuild.file).toBe("rebuild-c65a812d7265.txt"); // revision 48 (rebuild-17570ef64f7b.txt still served) // revision 47 (revision 43: rebuild-56dbc22743c3.txt)
  });
  it("Home and header wording", () => {
    expect(HOME_HEADING).toBe("Discover onchain apps and understand how they work.");
    expect(HOME_SUBTITLE).toBe("What each app does, who is in charge and what it is built on, in plain words.");
    expect(HEADER_PLACEHOLDER).toBe("Search an app, contract, token or address");
  });
});

describe("revision 39: good_to_know", () => {
  it("keeps valid tones, drops lines from open entries and unknown ids, caps at five", () => {
    const g = parseGoodToKnow([{ text: "A", tone: "good", lines: ["L1", "L9"] }, { text: "B", tone: "open", lines: ["L1"] }, { text: "C", tone: "maybe" }, { text: "D", tone: "care", lines: ["L2"] }, { text: "E", tone: "good" }, { text: "F", tone: "good" }, { text: "G", tone: "good" }], lines);
    expect(g.map((x) => x.text)).toEqual(["A", "B", "D", "E", "F"]);
    expect(g[0]!.lines).toEqual(["L1"]);
    expect(g[1]!.lines).toEqual([]);
  });
  it("an older page has none; the checklist builds the rows", () => {
    expect(parseGoodToKnow(undefined, lines)).toEqual([]);
    const rows = goodFromChecklist([
      { q: "Can someone change the rules?", a: "No. The contract has no owner.", lines: ["L1"] },
      { q: "Can more tokens or NFTs be created?", a: "Yes, the owner can mint.", lines: ["L2"] },
      { q: "Can it be paused, or can funds be frozen?", a: "Not checked yet.", lines: [] },
    ]);
    expect(rows.map((r) => r.tone)).toEqual(["good", "care", "open"]);
  });
});

describe("revision 39: activity", () => {
  const things = new Set([T]);
  it("keeps entries whose contract is a thing, whose event parses and whose holes are its fields", () => {
    const a = parseActivity(
      [
        { contract: T, event: "NameRegistered(string name, bytes32 indexed label, address indexed owner, uint256 cost, uint256 expires)", text: "{owner} registered {name}", line: "L1" },
        { contract: T, event: "Broken(", text: "x" },
        { contract: "eip155:1:0x0000000000000000000000000000000000000001", event: "A(address who)", text: "{who}" },
        { contract: T, event: "A(address who)", text: "{nobody} did it" },
      ],
      things,
      lines,
    );
    expect(a).toHaveLength(1);
    expect(a[0]!.chainId).toBe(1);
    expect(holesOf(a[0]!.text)).toEqual(["owner", "name"]);
    expect(parseStartBlock("19,258,213")).toBe(19258213);
    expect(parseStartBlock("0x10")).toBe(16);
    expect(parseStartBlock(-1)).toBe(null);
  });
  it("fills holes with ENS names or short addresses", () => {
    const names = new Map([["0xab00000000000000000000000000000000000001", "alice.eth"]]);
    expect(fillText("{who} added {word}", { who: "0xAB00000000000000000000000000000000000001", word: "hello" }, names)).toBe("alice.eth added hello");
    expect(fillText("{who}", { who: "0x1234000000000000000000000000000000abcd" + "00" }, new Map())).toBe("0x1234…cd00");
    expect(agoText(Date.now() - 3 * 60_000)).toBe("3 minutes ago");
  });
  it("scans back in chunks, stops at start_block or after 20 requests", async () => {
    const e: ActivityEvent = parseActivity([{ contract: T, event: "Ping(address indexed who)", text: "{who} pinged", line: "" }], things, lines)[0]!;
    let calls = 0;
    const rpc = async (_c: number, m: string) => {
      if (m === "eth_blockNumber") return "0x" + (1_000_000).toString(16);
      calls++;
      return [];
    };
    const r = await scanActivity([e], 990_000, rpc);
    expect(r.reachedStart).toBe(true);
    expect(r.rows).toEqual([]);
    calls = 0;
    const r2 = await scanActivity([e], null, rpc);
    // Revision 43: the head is one of the 20; nothing is kept back for block times when no row was found.
    expect(r2.requests).toBe(20);
    expect(calls).toBe(19);
  });
});

describe("revision 39: Home and Under the hood", () => {
  it("recent pages first, at most six; shared things need two pages", () => {
    const s = (id: string, built: number) => ({ id, hasPage: true, built }) as never;
    expect(recentOf([s("a", 1), s("b", 3), s("c", 2)]).map((x: { id: string }) => x.id)).toEqual(["b", "c", "a"]);
    const g = (id: string, to: string) => ({ id, graph: { things: [{ id: to, name: "Ethereum", kind: "chain" }], links: [{ from: id, type: "built_on", to }] } });
    expect(sharedThings([g("x.org", "eip155:1"), g("y.org", "eip155:1"), g("z.org", "eip155:8453")])).toEqual([{ id: "eip155:1", name: "Ethereum", kind: "chain", pages: ["x.org", "y.org"] }]);
  });
  it("More facts leaves out contracts and tokens; How it works takes the summary's first paragraph", () => {
    expect(["Main contract", "Contracts", "Tokens", "Website"].filter((l) => !HOOD_ELSEWHERE.test(l))).toEqual(["Website"]);
    expect(firstParagraph({ summary: [{ text: "One.", paragraph: 1 }, { text: "Two.", paragraph: 1 }, { text: "Three.", paragraph: 2 }] })).toBe("One. Two.");
  });
});
