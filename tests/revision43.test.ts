/**
 * Revision 43: the fix pass on the design pass. These replace the assertions that pinned the Home and Overview of
 * revisions 13 to 37 (the one-column Overview with Summary, The basics and Go deeper, a header app button, the old
 * headline). Route, wallet and request assertions stay in their own files.
 */
import "./legacy-gate";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Hex } from "viem";
import { ACTIONS, HOME_HEADING, HOME_TITLE } from "../src/config";
import { AppsSwitch, homeSections } from "../src/HomeViews";
import { useRecordModel } from "../src/model";
import { parsePage, type Page } from "../src/page";
import { OverviewTab, type Ui } from "../src/Record";
import { SuggestProvider } from "../src/Suggest";
import type { Activity } from "../src/useActivity";
import { DEEP_DELIVERY_PREVIOUS, DEEP_DELIVERY_R42, DEEP_DELIVERY_R46, DEEP_TEMPLATE, readDeepObjective } from "../src/bodies";
import { fillText, scanActivity, parseActivity, BudgetSpent, type ActivityEvent, type LogBudget } from "../src/product";
import { ensNames, meteredEnsClient } from "../src/ensBudget";
import { sortProjects, sortHash, sortOf, SORTS } from "../src/sorting";
import { AddrText } from "../src/AddrText";
import { INSTRUCTIONS } from "../src/instructions";

const h = (c: string) => c.repeat(64);
const req = (id: string, subject: string, kind: string) => ({ requestId: id as Hex, payer: "0x0085000000000000000000000000000000000000" as Hex, action: ACTIONS.research, body: "", bodyJson: { objective: "Research the project." }, kind, title: "", subject, template: "", amount: 1n, blockNumber: 11n, transactionHash: `0x${id.slice(2).padEnd(64, "0")}` as Hex });
const base = { time: null, ens: null, jobId: null, oracle: null, refusal: null, sourcesError: null, edit: null, changes: null, sources: null, page: null, via: null, rejected: null, doneTime: null, logo: null, logoHash: null, filesRead: true };
const pageJob = (page: Page): Activity => ({ ...base, req: req("0xa1", "proj.example", "add"), state: "completed", completion: { blockNumber: 12n, logIndex: 0, status: 0 }, page, fileHash: h("1") }) as unknown as Activity;
const ui: Ui = { filter: "all", setFilter: () => {}, openSet: new Set(), toggle: () => {}, openLines: () => {}, target: null };
function render(items: Activity[]) {
  function Harness() {
    const m = useRecordModel(items, null, "proj.example");
    return createElement(SuggestProvider, { subject: "proj.example", rec: m, children: createElement(OverviewTab, { m, ui, items, price: "", subjects: [] }) });
  }
  return renderToStaticMarkup(createElement(Harness));
}
const ADDR = "0x1234000000000000000000000000000000000abc";
const PAGE = {
  found: true,
  subject: { name: "Proj", one_line: `Wallet ${ADDR} controls the app.`, category: "app", app: { url: "https://proj.example/app", label: "Open Proj" } },
  infobox: [{ label: "Website", value: "proj.example", url: "https://proj.example/", lines: ["L1"] }],
  summary: [{ text: "Proj runs jobs.", lines: ["L1"], paragraph: 1 }],
  lines: [{ id: "L1", section: "money", text: "A job costs 5 USDC.", kind: "proof", rerun: "Chain 1, block 9: call price()", fact: { name: "Job price", value: "5", unit: "USDC" } }],
  sources: [{ id: "S1", ref: "https://proj.example/", type: "page" }],
  answers: {
    what_it_does: { text: "You post a job and an agent answers it.", lines: ["L1"], short: "Agents answer jobs" },
    who_controls_it: { text: "A 2-of-3 wallet can change the contracts and pause them at any time without notice to users.", lines: ["L1"], short: "A 2-of-3 wallet" },
    built_on: { text: "It runs on Ethereum.", lines: ["L1"], short: "Ethereum" },
  },
  open_questions: ["Who runs it?"],
};

describe("Overview: a reading column, a side column, the evidence under Under the hood", () => {
  const html = render([pageJob(parsePage(JSON.stringify(PAGE), "proj.example"))]);
  it("the app button: full width under the name on a phone, in the side column from 64rem (revision 44)", () => {
    const side = html.slice(html.indexOf('<aside class="pp-side"'));
    expect(side).toMatch(/<a class="btn btn-primary btn-wide pp-open-side" href="https:\/\/proj\.example\/app" target="_blank" rel="noopener noreferrer">Open the app/);
    const before = html.slice(0, html.indexOf('<aside class="pp-side"'));
    // One phone button before "In plain words"; CSS shows exactly one of the two at any width.
    expect(before.match(/btn-primary/g)).toHaveLength(1);
    expect(before).toMatch(/<a class="btn btn-primary btn-wide pp-open-phone" href="https:\/\/proj\.example\/app"/);
    const css = readFileSync("src/styles.css", "utf8");
    expect(css).toContain(".pp-side .pp-open-side { display: none; }");
    expect(css).toMatch(/@media \(min-width: 64rem\) \{\n  \.pp-open-phone \{ display: none; \}/);
    expect(html).not.toContain(">The basics</h2>");
    expect(html).not.toContain(">Go deeper</h2>");
  });
  it("In charge is the short answer", () => {
    // The full answer may be the tooltip; the shown text is the short value.
    const side = html.slice(html.indexOf('<aside class="pp-side"'), html.indexOf("</aside>")).replace(/ title="[^"]*"/g, "");
    expect(side).toContain("A 2-of-3 wallet");
    expect(side).not.toContain("pause them at any time");
  });
  it("Under the hood holds the evidence as fold-out rows: title, summary, then the chevron, in one summary button", () => {
    expect(html).toContain('<h2 id="hood-title">Under the hood</h2>');
    const folds = [...html.matchAll(/<summary class="fold-row">(.*?)<\/summary>/g)].map((m) => m[1]!);
    expect(folds.length).toBeGreaterThan(0);
    for (const f of folds) {
      expect(f.startsWith('<span class="fold-title">')).toBe(true);
      expect(f.endsWith('<span class="fold-chev" aria-hidden="true"></span>')).toBe(true);
    }
    expect(html.indexOf("In plain words")).toBeLessThan(html.indexOf('id="hood-title"'));
  });
  it("the lead follows the address rule", () => {
    const lead = /<p class="pp-one">(.*?)<\/p>/.exec(html)![1]!;
    expect(lead).toContain(`<code class="mono-addr addr-inline" title="${ADDR}" aria-label="${ADDR}">0x1234…0abc</code>`);
    expect(lead).not.toContain(`>${ADDR}<`);
  });
});

describe("Home: the heading, the Apps controls, sections", () => {
  it("has the current heading and title", () => {
    expect(HOME_HEADING).toBe("Discover onchain apps and understand how they work.");
    expect(HOME_TITLE).toBe("Swarmpedia: discover and understand onchain apps");
    expect(HOME_TITLE).toContain("Swarmpedia");
  });
  it("Cards | Table | Map, Cards pressed by default", () => {
    const sw = renderToStaticMarkup(createElement(AppsSwitch, { view: "cards", set: () => {} }));
    expect(sw).toMatch(/aria-pressed="true"[^>]*>Cards</);
    expect(sw).toContain('href="#/map">Map</a>');
  });
  it("twelve apps or fewer: one section; more: three recent and the rest, never twice", () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `a${i}.org`, hasPage: true, built: i, changed: i }) as never);
    expect(homeSections(rows(12)).recent).toEqual([]);
    const s = homeSections(rows(13));
    expect(s.recent.length).toBe(3);
    expect(s.apps.length).toBe(10);
    expect(s.apps.some((a) => s.recent.includes(a))).toBe(false);
  });
  it("the default sort is Recently built: the shown page's build time, not a later correction", () => {
    expect(SORTS[0]).toEqual({ key: "built", label: "Recently built" });
    expect(sortOf(null)).toBe("built");
    expect(sortHash("built")).toBe("#/");
    const rows = [{ id: "app-one", built: 100, changed: 500, counts: null }, { id: "app-two", built: 400, changed: 400, counts: null }] as never[];
    expect(sortProjects(rows, "built", new Map()).map((r: { id: string }) => r.id)).toEqual(["app-two", "app-one"]);
    expect(sortProjects(rows, "changed", new Map()).map((r: { id: string }) => r.id)).toEqual(["app-one", "app-two"]);
  });
});

describe("Deep research: every delivery sentence sent read back", () => {
  const subject = "fivewords.imd.site";
  const cur = DEEP_TEMPLATE.replace("<SUBJECT>", subject).replace("<PAGE>", "PAGE OBJECTIVE");
  it("the current one (revision 44), revision 42's and the earliest, nothing else", () => {
    expect(readDeepObjective(cur)).toEqual({ subject, page: "PAGE OBJECTIVE" });
    for (const line of [DEEP_DELIVERY_PREVIOUS, DEEP_DELIVERY_R42, DEEP_DELIVERY_R46]) {
      const old = cur.split("\n").slice(0, 3).concat(line).join("\n");
      expect(readDeepObjective(old)).toEqual({ subject, page: "PAGE OBJECTIVE" });
    }
    expect(readDeepObjective(cur.replace("never files", "no files"))).toBe(null);
    expect(DEEP_DELIVERY_R42).toContain("Also capture up to four screenshots (the top of each main page, 1280 by 960, no wallet connected) and the logo as PNG files");
    expect(DEEP_DELIVERY_R46).toContain("Also deliver up to four screenshots (1280 by 960, no wallet connected) and the logo as PNG, each listed in the page JSON with its sha256. If you cannot, say so in notes.");
    expect(cur).not.toContain("screenshots"); // revision 47: pictures are their own job
  });
});

describe("Latest activity: at most 20 requests, every chain read, addresses whole until rendered", () => {
  const T = "0x" + "11".repeat(20);
  const ev = (chain: number): ActivityEvent => ({ contract: `eip155:${chain}:${T}`, chainId: chain, address: T, event: "Ping(address who)", text: "{who} used the app.", line: "" }) as unknown as ActivityEvent;
  it("five chains whose first endpoint refuses: a log read on each, within 20", async () => {
    let posts = 0;
    const logs = new Map<number, number>();
    const rpc = async (chain: number, method: string, _p: unknown[], budget?: LogBudget) => {
      // Two endpoints: the first answers 429, the fallback works. Each POST is charged as publicRpc does.
      for (let i = 0; i < 2; i++) {
        if (budget) {
          if (budget.left <= 0) throw new BudgetSpent();
          budget.left--;
          budget.sent++;
        }
        posts++;
        if (i === 0) continue;
        if (method === "eth_getLogs") logs.set(chain, (logs.get(chain) ?? 0) + 1);
        return method === "eth_blockNumber" ? "0x186a0" : [];
      }
      throw new Error("HTTP 429");
    };
    const r = await scanActivity([1, 8453, 10, 42161, 137].map(ev), null, rpc);
    expect(posts).toBeLessThanOrEqual(20);
    expect(r.requests).toBe(posts);
    expect([1, 8453, 10, 42161, 137].map((c) => logs.get(c) ?? 0).every((n) => n >= 1)).toBe(true);
    expect(r.chains.every((c) => !c.unread)).toBe(true);
  });
  it("seven chains that all refuse: still never more than 20 POSTs", async () => {
    let posts = 0;
    const rpc = async (_c: number, method: string, _p: unknown[], budget?: LogBudget) => {
      for (let i = 0; i < 3; i++) {
        if (budget) {
          if (budget.left <= 0) throw new Error("HTTP 429");
          budget.left--;
          budget.sent++;
        }
        posts++;
      }
      if (method === "eth_blockNumber") return "0x186a0";
      throw new Error("HTTP 429");
    };
    const chains = [1, 8453, 10, 42161, 137, 56, 100];
    await scanActivity(chains.map(ev), null, rpc).catch(() => null);
    expect(posts).toBeLessThanOrEqual(20);
  });
  it("ENS lookups are charged to what is left and stop when it is spent", async () => {
    let posts = 0;
    const fetchFn = (async () => {
      posts++;
      return new Response("rate limited", { status: 429 });
    }) as typeof fetch;
    const budget = { left: 1, sent: 0 };
    const names = await ensNames(["0x" + "22".repeat(20), "0x" + "33".repeat(20)], budget, meteredEnsClient(budget, "https://rpc.invalid", fetchFn));
    expect(posts).toBe(1);
    expect(budget.left).toBe(0);
    expect(names.size).toBe(0);
  });
  it("an unnamed wallet stays whole for AddrText, which shortens it with a tooltip", () => {
    const t = fillText("{who} used the app.", { who: ADDR }, new Map(), true);
    expect(t).toBe(`${ADDR} used the app.`);
    const html = renderToStaticMarkup(createElement(AddrText, { text: t }));
    expect(html).toBe(`<code class="mono-addr addr-inline" title="${ADDR}" aria-label="${ADDR}">0x1234…0abc</code> used the app.`);
  });
});

describe("Instructions: the short answers rule", () => {
  it("is in the current rebuild file, which is served and published", () => {
    const cur = readFileSync(`public/instructions/${INSTRUCTIONS.rebuild.file}`, "utf8");
    expect(cur).toContain("Each of the three answers also has short: the same answer in at most six words, such as 'A 2-of-3 wallet', 'Nobody' or 'Ethereum and IMD'.");
    expect(readFileSync(`dist/instructions/${INSTRUCTIONS.rebuild.file}`, "utf8")).toBe(cur);
  });
});

describe("Help, agents.md and the share image describe the current Home and Overview", () => {
  it("help copy", () => {
    expect(readFileSync("src/Docs.tsx", "utf8")).toContain("On Home, look up an app or browse Apps as cards, a table or a map. Open Overview to see what the app does, who's in charge and what it's built on. Open Under the hood for contracts and evidence, or Record for individual lines.");
  });
  it("agents.md", () => {
    const md = readFileSync("public/agents.md", "utf8");
    expect(md).toContain("## Current layout (revision 43)");
    expect(md).toContain("**Cards | Table | Map**");
    expect(md).toContain("Under the hood");
    expect(md).not.toContain("Cards | List");
    expect(readFileSync("dist/agents.md", "utf8")).toBe(md);
  });
});
