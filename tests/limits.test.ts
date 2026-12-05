/**
 * Revision 44: every objective the site sends fits its order's limit (src/config.ts ORDER_LIMITS): a goal (Deep
 * research) 3,000 characters, a new job 8,000, a continued job 7,000. Built for a 1, a 40 and a 100 character subject,
 * with a page and the channels the page lists, the way the site builds them (channels fitted, then the order checked).
 */
import { describe, expect, it } from "vitest";
import { artifactUrl, DEEP_BUDGET, DEEP_TEMPLATE, deepObjective, readDeepObjective, type ChannelTie } from "../src/bodies";
import { changesBody } from "../src/changes";
import { ACTIONS, ORDER_LIMITS } from "../src/config";
import { CHANGES, DEEP, FIRST_PAGE, REBUILD } from "../src/requests";
import { askFor, lengthProblem } from "../src/requests/ask";
import { keyFactTarget, noTarget, sentenceTarget } from "../src/changes";
import { fitDeepPrior, LEADS_HINT, rebuildAsk } from "../src/App";
import { fitPrior } from "../src/model";
import { plainRefusal } from "../src/ActivityList";
import type { SubjectRef } from "../src/subject";
import { shapeOf } from "../src/counts";

const h = (c: string) => c.repeat(64);
/** A domain id of exactly n characters (n >= 5), and a bare id of 1 character. */
function subjectOf(n: number): SubjectRef {
  if (n < 5) return { id: "x".repeat(n), domain: "x".repeat(n), address: "", chainId: null };
  const tld = ".com";
  let left = n - tld.length;
  const labels: string[] = [];
  while (left > 0) {
    const take = Math.min(63, left);
    if (left - take === 1 || take < 1) break;
    labels.push("a".repeat(take));
    left -= take + 1;
  }
  let id = labels.join(".") + tld;
  while (id.length < n) id = "b" + id;
  id = id.slice(id.length - n);
  return { id, domain: id, address: "", chainId: null };
}
const SUBJECTS = [subjectOf(1), subjectOf(40), subjectOf(100)];
const PRIOR = { files: [artifactUrl(h("a")), artifactUrl(h("b")), artifactUrl(h("c"))], answers: [] };
const CHANNELS: ChannelTie[] = Array.from({ length: 40 }, (_, i) => ({ url: `https://channel-${i}.example.com/a/long/path/to/the/official/account`, tie: i % 3 === 0 ? "strong" : "weak" }));
const CHANGE_LIST = [
  { id: "1", type: "wrong" as const, target: sentenceTarget("It is run by a team."), note: "n".repeat(1000), links: ["https://example.com/source"] },
  { id: "2", type: "backing" as const, target: keyFactTarget("Supply", "about 1 billion", "0xjob:L2"), note: "", links: ["https://example.com/b"] },
  { id: "3", type: "new_line" as const, target: noTarget(), note: "The docs moved.", links: [] },
];
const limitOf = (action: string) => ORDER_LIMITS[action]!.max;

describe("every objective fits its order", () => {
  it("lists the three order limits", () => {
    expect(limitOf(ACTIONS.goal)).toBe(3000);
    expect(limitOf(ACTIONS.research)).toBe(8000);
    expect(Object.values(ORDER_LIMITS).map((l) => l.max)).toContain(7000);
  });
  for (const s of SUBJECTS) {
    describe(`a ${s.id.length}-character subject`, () => {
      it("Deep research, first page and rebuild, stays within 3,000 (and the 2,800 budget)", () => {
        for (const hasPage of [false, true]) {
          const a = rebuildAsk(hasPage ? PRIOR : { files: [], answers: [] }, s, hasPage, CHANNELS, 0, [], true);
          const o = String(a.body.objective);
          expect(a.action).toBe(ACTIONS.goal);
          expect(o.length).toBeLessThanOrEqual(DEEP_BUDGET);
          expect(o.length).toBeLessThanOrEqual(limitOf(ACTIONS.goal));
          expect(a.warning).toBeUndefined();
          expect(o.split("\n")[0]).toBe(`Swarmpedia rec-test-1 add ${s.id}`);
          expect(o).toContain("BEGIN PAGE JSON");
          expect(readDeepObjective(o)?.subject).toBe(s.id);
          // The job check still reads a fitted Deep objective as this site's own.
          if (s.id.length > 4) expect(shapeOf({ subject: s.id, kind: "deep", bodyJson: a.body }).ok).toBe(true);
        }
      });
      it("a first page and a rebuild job stay within 8,000", () => {
        for (const [hasPage, kind] of [[false, FIRST_PAGE], [true, REBUILD]] as const) {
          const a = rebuildAsk(hasPage ? PRIOR : { files: [], answers: [] }, s, hasPage, CHANNELS.slice(0, 10), 30, [], false);
          expect(a.kindId).toBe(kind.id);
          expect(String(a.body.objective).length).toBeLessThanOrEqual(limitOf(ACTIONS.research));
          expect(a.warning).toBeUndefined();
        }
      });
      it("a set of changes stays within 8,000", () => {
        const a = askFor(CHANGES, { changes: CHANGE_LIST, prior: PRIOR, channels: CHANNELS.slice(0, 10), subject: s, refOf: () => "F1:L3", moreChannels: 30 }, { title: "changes" });
        expect(String(a.body.objective).length).toBeLessThanOrEqual(limitOf(ACTIONS.research));
        expect(changesBody(CHANGE_LIST, PRIOR, [], s, () => "F1:L3").objective.length).toBeLessThanOrEqual(limitOf(ACTIONS.research));
        expect(a.warning).toBeUndefined();
      });
    });
  }
  it("the Deep objective of a 100-character subject with no earlier page is at most 2,800 characters", () => {
    const o = deepObjective({ files: [], answers: [] }, subjectOf(100), [], 0, { first: true });
    expect(subjectOf(100).id.length).toBe(100);
    expect(o.length).toBeLessThanOrEqual(2800);
  });
  it("keeps the picture request in its short form", () => {
    // Revision 47: a Deep run hands back only its report; pictures are their own job (src/research.ts).
    expect(DEEP_TEMPLATE).not.toMatch(/screenshot|logo|PNG/i);
    expect(DEEP_TEMPLATE.split("\n")[3]).toBe("Paste the page JSON in full in the write-up between a line BEGIN PAGE JSON and a line END PAGE JSON. You hand back only the write-up, never files.");
    expect(DEEP_TEMPLATE.split("\n")[1]).toBe("Research only: build nothing, deploy nothing, publish nothing and open no other job.");
  });
});

describe("an objective over its limit is never offered for payment", () => {
  it("says by how much, in one plain line", () => {
    const leads = Array.from({ length: 10 }, (_, i) => `https://example.com/${i}/${"r".repeat(150)}`);
    const a = rebuildAsk(PRIOR, subjectOf(100), true, [], 0, leads, true);
    const o = String(a.body.objective);
    expect(o.length).toBeGreaterThan(3000);
    expect(a.warning).toBe(`The request text is too long: ${o.length.toLocaleString("en-US")} characters, ${(o.length - 3000).toLocaleString("en-US")} over the 3,000 a Deep research order accepts. ${LEADS_HINT}`);
    expect(lengthProblem(ACTIONS.goal, { objective: "x".repeat(3000) })).toBeNull();
    expect(lengthProblem(ACTIONS.goal, { objective: "x".repeat(3001) })).toMatch(/1 over the 3,000/);
    expect(lengthProblem(ACTIONS.research, { objective: "x".repeat(8001) })).toMatch(/1 over the 8,000 a new job/);
    expect(lengthProblem(ACTIONS.oracle, { question: "x".repeat(9000) })).toBeNull();
    expect(DEEP.action).toBe(ACTIONS.goal);
  });
  it("Activity words IMD's refusal plainly and keeps the raw reason", () => {
    expect(plainRefusal("body_invalid: objective: Too big: expected string to have <=3000 characters")).toBe("the request text was too long. Nothing was built.");
    expect(plainRefusal("insufficient allowance")).toBeNull();
  });
});

describe("a Deep rebuild with a long history still fits (revision 45)", () => {
  // A 100-character subject (63 a, a dot, 32 b, .com), its page and 14 results not yet folded in, 64-character hashes.
  const id = "a".repeat(63) + "." + "b".repeat(32) + ".com";
  const s: SubjectRef = { id, domain: id, address: "", chainId: null };
  const hx = (i: number) => i.toString(16).padStart(64, "c");
  const results = Array.from({ length: 14 }, (_, i) => ({ id: `r${i}`, url: artifactUrl(hx(i + 1)) }));
  const fit = fitPrior(artifactUrl(hx(0)), results, [], () => 0);
  it("Quick takes every result; Deep keeps F1 and the newest results within 2,800", () => {
    expect(id.length).toBe(100);
    const q = rebuildAsk(fit.prior, s, true, [], 0, [], false);
    expect(q.warning).toBeUndefined();
    expect(String(q.body.objective)).toContain(artifactUrl(hx(14)));
    const d = rebuildAsk(fit.prior, s, true, [], 0, [], true);
    const o = String(d.body.objective);
    expect(o.length).toBeLessThanOrEqual(DEEP_BUDGET);
    expect(d.warning).toBeUndefined();
    expect(d.deepLeftOut).toBeGreaterThan(0);
    // The page shown stays F1; the newest result stays; the oldest is what was left out.
    expect(o).toContain(`[F1] ${artifactUrl(hx(0))}`);
    expect(o).toContain(artifactUrl(hx(14)));
    expect(o).not.toContain(artifactUrl(hx(1)));
    expect(readDeepObjective(o)?.subject).toBe(id);
    expect(shapeOf({ subject: id, kind: "deep", bodyJson: d.body }).ok).toBe(true);
  });
  it("with panel answers and files to reconsider too, and for every subject length", () => {
    const answers = Array.from({ length: 6 }, (_, i) => ({ title: `Question ${i + 1}?`, answer: "An answer ".repeat(12), agreed: 3, size: 5, url: "https://example.com/answer/" + i }));
    for (const subject of SUBJECTS) {
      const p = { ...fit.prior, answers, reconsider: [artifactUrl(hx(40)), artifactUrl(hx(41))] };
      const d = rebuildAsk(p, subject, true, CHANNELS, 0, [], true);
      expect(String(d.body.objective).length).toBeLessThanOrEqual(DEEP_BUDGET);
      expect(String(d.body.objective)).toContain(`[F1] ${artifactUrl(hx(0))}`);
      expect(d.warning).toBeUndefined();
    }
  });
  it("fitDeepPrior drops answers, then files to reconsider, then the oldest results, never F1", () => {
    const p = { files: ["F1", "old", "new"], answers: [{ title: "q", answer: "a", agreed: 1, size: 1, url: "" }], reconsider: ["re"] };
    const steps: string[] = [];
    const r = fitDeepPrior(p, (x) => {
      steps.push(`${x.files.join(",")}|${x.answers.length}|${(x.reconsider ?? []).join(",")}`);
      return x.files.length + x.answers.length + (x.reconsider?.length ?? 0);
    }, 1);
    expect(r.prior.files).toEqual(["F1"]);
    expect(r.leftOut).toBe(4);
    expect(steps).toEqual(["F1,old,new|1|re", "F1,old,new|0|re", "F1,old,new|0|", "F1,new|0|", "F1|0|"]);
  });
  it("the length warning names links only when the visitor gave some", () => {
    expect(lengthProblem(ACTIONS.goal, { objective: "x".repeat(3100) })).toBe("The request text is too long: 3,100 characters, 100 over the 3,000 a Deep research order accepts.");
  });
});
