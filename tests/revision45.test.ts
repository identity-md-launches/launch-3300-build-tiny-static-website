/**
 * Revision 45: the map's "Who can change it" column holds only owned_by and can_change; an app with neither shows one
 * quiet "Nobody" box; a deployer is never a box, and its app's detail box says "Deployed by". Every map address follows
 * the address rule (ENS name, else 0x1234…abcd with the full address as its tooltip).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CONTROL_TYPES, LINK_TYPES, SAMPLE_PAGES, deployersOf, hasControlLink, layoutMap, type LinkType } from "../src/graph";
import { addressOfId, mapLabel } from "../src/Explorer";

const all = new Set<LinkType>(LINK_TYPES);
describe("the map's control column", () => {
  it("holds only owned_by and can_change", () => {
    expect([...CONTROL_TYPES].sort()).toEqual(["can_change", "owned_by"]);
    const m = layoutMap(SAMPLE_PAGES, all);
    const left = m.boxes.filter((b) => b.col === 0);
    // Example Swap's shared wallet (owned_by), Example Lend not checked, Example NFT: Nobody.
    expect(left.map((b) => b.name).sort()).toEqual(["Nobody", "exswap.eth", "not checked yet"]);
    expect(m.edges.some((e) => e.type === "deployed_by")).toBe(false);
    expect(m.boxes.some((b) => b.id === "eip155:8453:0x4444444444444444444444444444444444444444")).toBe(false);
    const nobody = left.find((b) => b.name === "Nobody")!;
    expect(nobody.kind).toBe("nobody");
    expect(m.edges.filter((e) => e.to === nobody.key).map((e) => e.from)).toEqual(["s:example-nft.art"]);
  });
  it("hiding owned_by never makes up a Nobody box", () => {
    const on = new Set<LinkType>(LINK_TYPES.filter((t) => t !== "owned_by"));
    const m = layoutMap(SAMPLE_PAGES, on);
    expect(m.boxes.filter((b) => b.name === "Nobody")).toHaveLength(1);
    expect(hasControlLink(SAMPLE_PAGES[0]!)).toBe(true);
    expect(hasControlLink(SAMPLE_PAGES[2]!)).toBe(false);
  });
  it("lists the deployer in the app's detail box", () => {
    expect(deployersOf(SAMPLE_PAGES[2]!)).toEqual(["eip155:8453:0x4444444444444444444444444444444444444444"]);
    const src = readFileSync("src/Explorer.tsx", "utf8");
    expect(src).toContain('<h3 className="small">Deployed by</h3>');
  });
});

describe("the address rule on the map", () => {
  const id = "eip155:8453:0x4444444444444444444444444444444444444444";
  it("shortens an address name and keeps the full address as tooltip", () => {
    expect(addressOfId(id)).toBe("0x4444444444444444444444444444444444444444");
    expect(mapLabel("0x4444444444444444444444444444444444444444", id)).toEqual({ text: "0x4444…4444", title: "0x4444444444444444444444444444444444444444" });
    expect(mapLabel("Safe 0xcecc29b037f5064fcdf45a5c318f132ef76aa551", "eip155:1:0xcecc29b037f5064fcdf45a5c318f132ef76aa551").text).toBe("Safe 0xcecc…a551");
  });
  it("prefers the ENS name", () => {
    expect(mapLabel("0x4444444444444444444444444444444444444444", id, "deployer.eth")).toEqual({ text: "deployer.eth", title: "0x4444444444444444444444444444444444444444" });
  });
  it("leaves a plain name alone", () => {
    expect(mapLabel("Ethereum", "eip155:1")).toEqual({ text: "Ethereum" });
  });
});
