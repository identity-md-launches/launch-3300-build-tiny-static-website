/**
 * Revision 46: the Deep text is fitted with the visitor's links included and never offered over 2,800; an app with
 * no control link always gets one Nobody box; map detail lists follow the address rule; the tray says by how much.
 */
import { DEEP_DELIVERY_R46, DEEP_TEMPLATE } from "../src/bodies";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { deepBudgetProblem, rebuildAsk } from "../src/App";
import { DEEP_BUDGET } from "../src/bodies";
import { LINK_TYPES, SAMPLE_PAGES, layoutMap, type LinkType } from "../src/graph";
import { UserLink } from "../src/Explorer";
import { trayTooLong } from "../src/Suggest";
import type { SubjectRef } from "../src/subject";

const SUBJECT = `${"a".repeat(40)}.${"b".repeat(37)}.compute.amazonaws.com`;
const ref = (id: string) => ({ id, domain: id, address: null, chainId: null }) as unknown as SubjectRef;

describe("Deep research is fitted with the visitor's links", () => {
  it("the reported 100-character subject is 1,548 characters with no links and fits", () => {
    expect(SUBJECT.length).toBe(100);
    const a = rebuildAsk({ files: [], answers: [] }, ref(SUBJECT), false, [], 0, [], true);
    const o = String(a.body.objective);
    expect(o.length).toBeLessThanOrEqual(DEEP_BUDGET);
    expect(a.warning).toBeUndefined();
  });
  it("a long link that lands between 2,800 and 3,000 disables review and says by how much", () => {
    const base = String(rebuildAsk({ files: [], answers: [] }, ref(SUBJECT), false, [], 0, [], true).body.objective).length;
    // Revision 47 shortened the delivery line (no pictures): the lead grows by the same amount to land at 2,900 again.
    const lead = `https://example.com/${"r".repeat(1309 + DEEP_DELIVERY_R46.length - DEEP_TEMPLATE.split("\n")[3]!.length)}`;
    const a = rebuildAsk({ files: [], answers: [] }, ref(SUBJECT), false, [], 0, [lead], true);
    const o = String(a.body.objective);
    expect(o.length).toBeGreaterThan(DEEP_BUDGET);
    expect(o.length).toBeLessThanOrEqual(3000);
    expect(o.length).toBeGreaterThan(base);
    expect(a.warning).toBe(`The request text is too long: ${o.length.toLocaleString("en-US")} characters, ${(o.length - 2800).toLocaleString("en-US")} over the 2,800 this site allows a Deep request (IMD refuses more than 3,000). Remove or shorten links in Research to start from, or choose Quick.`);
  });
  it("Quick with the same link has no Deep warning", () => {
    const a = rebuildAsk({ files: [], answers: [] }, ref(SUBJECT), false, [], 0, [`https://example.com/${"r".repeat(1309)}`], false);
    expect(a.warning).toBeUndefined();
  });
  it("deepBudgetProblem is silent at 2,800", () => {
    expect(deepBudgetProblem(2800, true)).toBeUndefined();
    expect(deepBudgetProblem(2801, false)).toMatch(/1 over the 2,800 .* Choose Quick\.$/);
  });
});

describe("Nobody with any link filter", () => {
  it("every subject without a control link has exactly one Nobody box, whichever types are on", () => {
    for (const off of [null, ...LINK_TYPES]) {
      const on = new Set<LinkType>(LINK_TYPES.filter((t) => t !== off));
      const m = layoutMap(SAMPLE_PAGES, on);
      for (const id of ["example-lend.xyz", "example-nft.art"]) {
        const to = m.edges.filter((e) => e.from === `s:${id}` && m.boxes.find((b) => b.key === e.to)?.col === 0).map((e) => m.boxes.find((b) => b.key === e.to)!);
        expect(to.map((b) => b.name)).toEqual(["Nobody"]);
      }
      expect(m.boxes.some((b) => b.name === "not checked yet")).toBe(false);
    }
  });
});

describe("map detail lists follow the address rule", () => {
  const hex = "0x1111111111111111111111111111111111111111";
  it("shortens an address-named page, keeps the full address as the link's tooltip", () => {
    const html = renderToStaticMarkup(createElement(UserLink, { id: `1:${hex}`, name: hex }));
    expect(html).toContain("0x1111…1111");
    expect(html).toContain(`title="${hex}"`);
    expect(html).toContain('href="#/s/');
    expect(html.replace(/title="[^"]*"|aria-label="[^"]*"|href="[^"]*"/g, "")).not.toContain(hex);
  });
  it("uses the ENS name when there is one", () => {
    const html = renderToStaticMarkup(createElement(UserLink, { id: `1:${hex}`, name: hex, ens: "one.eth" }));
    expect(html).toContain(">one.eth<");
  });
  it("leaves a plain name alone", () => {
    expect(renderToStaticMarkup(createElement(UserLink, { id: "example.art", name: "Example Art", sample: true }))).toBe("<span>Example Art</span>");
  });
});

describe("the tray says by how much", () => {
  it("over the order's 8,000", () => {
    expect(trayTooLong(10122)).toBe("The request text is too long: 10,122 characters, 2,122 over the 8,000 a new job accepts. Remove a change or shorten a note.");
  });
  it("within 8,000 but over the site's 7,900", () => {
    expect(trayTooLong(7950)).toBe("The request text is too long: 7,950 characters, 50 over the 7,900 this site allows a set of changes. Remove a change or shorten a note.");
  });
});
