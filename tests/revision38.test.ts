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
    // Example Lend has no control link: one quiet "Nobody" box on the left (revision 46, item 13).
    expect(l.boxes.some((b) => b.kind === "unknown")).toBe(false);
    expect(l.boxes.filter((b) => b.kind === "nobody" && b.col === 0)).toHaveLength(2);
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
    expect(b.objective).not.toContain("artifacts/page.json"); // revision 48: a Deep run hands back only its write-up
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

/* ---------- Revision 38 review findings ---------- */
import { countedOf } from "../src/counts";
import { settleReads, type Activity } from "../src/useActivity";
import { MAP_BOX_H, usedByLinks, whatOf } from "../src/graph";
import { tokenChains } from "../src/Record";

describe("review 2dc1998b: a completed Deep request reaches the page reader", () => {
  const subject = refFromId("uniswap.org");
  const body = deepBody({ files: [], answers: [] }, subject, [], 0, { first: true });
  const deepReq = (): Activity =>
    ({
      req: { requestId: "0xd1", payer: "0x01", action: ACTIONS.goal, body: JSON.stringify(body), bodyJson: body, kind: "deep", title: "", subject: "uniswap.org", template: "", amount: 0n, blockNumber: 100n, logIndex: 0 },
      completion: { blockNumber: 120n, logIndex: 0, uri: "" },
      state: "completed", time: null, ens: null, jobId: "b5ab4bb5-5139-4edf-ab56-44865c75cf41", oracle: null, refusal: null, sources: null, sourcesError: null, edit: null,
      fileHash: "a".repeat(64), page: null, via: null, rejected: null, doneTime: null, filesRead: false, notRead: null,
    }) as unknown as Activity;
  it("the gate counts it like an add job", () => {
    const a = deepReq();
    expect(shapeOf(a.req).ok).toBe(true);
    expect(countedOf([a]).counted.has("0xd1")).toBe(true);
  });
  it("settleReads reads it in full once, and a failed read gets the Deep status only after reading", async () => {
    let calls = 0;
    const out = await settleReads([deepReq()], async (a) => {
      calls++;
      return { ...a, filesRead: true, page: parsePage(JSON.stringify({ found: true, subject: { name: "Uniswap", one_line: "Swaps." }, summary: [], lines: [] }), "uniswap.org") };
    });
    expect(calls).toBe(1);
    expect(out[0]!.notRead).toBeNull();
    expect(out[0]!.page?.name).toBe("Uniswap");
  });
});

describe("review 7aaf6075: a failed page.json falls back to the write-up", () => {
  it("reads the report's verified BEGIN PAGE JSON block when the listed page answers 404", async () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const report = "# Write-up\nBEGIN PAGE JSON\n{\"found\":true,\"subject\":{\"name\":\"X\"}}\nEND PAGE JSON\n";
    const h = await sha(report);
    const asked: string[] = [];
    const get = (async (url: string) => {
      asked.push(url);
      if (url.endsWith("/result")) return new Response(JSON.stringify({ files: [{ name: "page", path: "artifacts/page.json", hash: "a".repeat(64) }, { name: "report", path: "artifacts/goal/writeup/report.md", hash: h }] }));
      return url.endsWith(h) ? new Response(report) : new Response("", { status: 404 });
    }) as typeof fetch;
    const got = await fetchGoalPage("b5ab4bb5-5139-4edf-ab56-44865c75cf41", get);
    expect(JSON.parse(got.text).subject.name).toBe("X");
    expect(asked.filter((u) => u.includes("/artifacts/"))).toHaveLength(2);
  });
  it("falls back when the page file fails the page checks too, and throws only when both fail", async () => {
    const files: Record<string, string> = { ["b".repeat(64)]: "{}" };
    const get = (async (url: string) => {
      if (url.endsWith("/result")) return new Response(JSON.stringify({ files: [{ name: "page", path: "artifacts/page.json", hash: "b".repeat(64) }] }));
      return new Response("", { status: 404 });
    }) as typeof fetch;
    void files;
    await expect(fetchGoalPage("ce2219b2-e3a6-4688-82ad-dc5aeb81a25a", get, () => { throw new Error("not a page"); })).rejects.toThrow(/page\.json: .*write-up/);
  });
});

describe("review 1050cff3 / 89bffd59 / d1563f41 / 443e934a: the map and Used by", () => {
  const all = new Set(LINK_TYPES);
  it("draws the app's token on the right with a token-of arrow, and the chip controls it", () => {
    const l = layoutMap(SAMPLE_PAGES, all);
    const exs = l.boxes.find((b) => b.name === "EXS")!;
    expect(exs.col).toBe(2);
    expect(l.edges.filter((e) => e.type === "token_of" && e.to === exs.key)).toHaveLength(1);
    expect(l.edges.filter((e) => e.type === "paid_in" && e.to === exs.key)).toHaveLength(1);
    const off = layoutMap(SAMPLE_PAGES, new Set(LINK_TYPES.filter((t) => t !== "token_of")));
    expect(off.edges.some((e) => e.type === "token_of")).toBe(false);
    // Still on the map through paid in.
    expect(off.boxes.some((b) => b.name === "EXS")).toBe(true);
  });
  it("gives every arrow its own path and every label its own clear box", () => {
    const l = layoutMap(SAMPLE_PAGES, all);
    const paths = l.edges.map((e) => e.d);
    expect(new Set(paths).size).toBe(paths.length);
    const labels = l.edges.filter((e) => e.lw > 0);
    for (let i = 0; i < labels.length; i++)
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i]!;
        const b = labels[j]!;
        const ox = Math.min(a.lx + a.lw / 2, b.lx + b.lw / 2) - Math.max(a.lx - a.lw / 2, b.lx - b.lw / 2);
        const oy = Math.min(a.ly + a.lh / 2, b.ly + b.lh / 2) - Math.max(a.ly - a.lh / 2, b.ly - b.lh / 2);
        expect(ox > 0 && oy > 0, `${a.label} and ${b.label} overlap`).toBe(false);
      }
    // Each arrow leaves its app's box and reaches the far box.
    const nft = l.boxes.find((b) => b.name === "Example NFT")!;
    for (const e of l.edges.filter((x) => x.from === nft.key)) {
      const y0 = Number(/^M\S+ (\S+)/.exec(e.d)![1]);
      expect(y0).toBeGreaterThan(nft.y);
      expect(y0).toBeLessThan(nft.y + MAP_BOX_H);
    }
  });
  it("describes a subject by its one_line and a thing by its what", () => {
    const pages = SAMPLE_PAGES.map((p) => (p.id === "example-swap.org" ? { ...p, what: "Swap one token for another." } : p));
    expect(whatOf("example-swap.org", pages, "example-swap.org")).toBe("Swap one token for another.");
    // Without its own one_line, what another page says of it.
    expect(whatOf("example-swap.org", SAMPLE_PAGES, "example-swap.org")).toBe("A token swap app.");
    expect(whatOf("eip155:1:0x3333333333333333333333333333333333333333", SAMPLE_PAGES)).toBe("A shared wallet that needs 3 of 5 signers.");
  });
  it("keeps the line each Used by entry rests on", () => {
    const u = usedByLinks("example-swap.org", SAMPLE_PAGES);
    expect(u.map((x) => [x.page.id, x.line])).toEqual([["example-lend.xyz", "L2"]]);
    // An older page with no links of its own is still a reverse-link target.
    expect(usedByLinks("example-swap.org", SAMPLE_PAGES.filter((p) => p.id !== "example-swap.org")).map((x) => x.page.id)).toEqual(["example-lend.xyz"]);
  });
  it("Connections renders a line control beside each Used by entry", () => {
    const src = readFileSync("src/Explorer.tsx", "utf8");
    expect(src).toContain('href={subjectHref(u.page.id, `line-${u.line}`)}');
  });
  it("the side panel shows an address by the address rule, the full address as its tooltip (revision 45)", () => {
    const src = readFileSync("src/Explorer.tsx", "utf8");
    expect(src).toContain("<IdText id={box.id}");
    expect(src).toContain('<code className="mono-addr" title={addr} aria-label={addr}>');
  });
});

describe("review a5cb459a: every subject's summary is loaded for the map", () => {
  it("the digest queue reads subjects with no summary, not only those visited", () => {
    const src = readFileSync("src/digest.ts", "utf8");
    expect(src).toContain("!known.has(id)");
    expect(src).not.toContain("if (!its || open || !read");
  });
});

describe("review 2e0f25cc: the basics", () => {
  it("token chains are one line each, Ethereum first", () => {
    const c = tokenChains({ address: "0xb", chain: "Base", also: [{ address: "0xa", chain: "Ethereum" }, { address: "0xc", chain: "Arbitrum", note: "bridged" }] }, "Base");
    expect(c.map((x) => x.chain)).toEqual(["Ethereum", "Base", "Arbitrum"]);
  });
  it("one grid at every width, values left-aligned, status as an icon with a focusable tooltip", () => {
    const css = readFileSync("src/styles.css", "utf8");
    expect(css).toContain(".ov-page .basics .kf-row { display: grid; grid-template-columns: 9rem minmax(0, 1fr) 44px 32px;");
    expect(css).toContain("grid-template-columns: 6.25rem minmax(0, 1fr) 36px 28px;");
    expect(css).not.toContain(".ov-page .basics .kf-value { text-align: end");
    expect(css).toContain(".status-mark[data-tip]:hover::after, .status-mark[data-tip]:focus-visible::after");
    const rec = readFileSync("src/Record.tsx", "utf8");
    expect(rec).toContain('data-tip={tip} tabIndex={0}');
  });
});

describe("review 906ffc88 / c84f56a3: thumbnails and marks", () => {
  it("thumbnails are read when their row scrolls into view, never shown as numbers", () => {
    const src = readFileSync("src/Overview.tsx", "utf8");
    expect(src).toContain("new IntersectionObserver(");
    expect(src).not.toContain("g-thumb-num");
  });
  it("How it works keeps the last word and its mark in one mark-tail span", () => {
    const src = readFileSync("src/Overview.tsx", "utf8");
    expect(src).toContain("const body = <MarkedText text={s.text} kind={s.kind} />;");
    expect(src).not.toContain('{"\\u2060"}');
  });
});
