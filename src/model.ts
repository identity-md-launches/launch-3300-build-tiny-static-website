import { newestPictures } from "./research";
import { declaredShots, pictureLogoOf, type AnswerKey } from "./facts";
import { ANSWER_KEYS, contractId, isNotChecked, type GraphPage, type Link, type Thing } from "./graph";
import { questionsOf, type QuestionState } from "./questions";
/**
 * What the site shows for one subject, derived from Activity.
 *
 * The page shown is the subject's newest completed page result. An earlier result (page, sources or edit) is
 * folded into it ONLY when its artifact URL appears in the objective of the request that produced the page
 * shown, as read from that request's body in the Intake's Requested event. Time order alone never counts.
 * Record shows the lines of the page shown plus those of every completed sources and edit result not folded
 * in. <PRIOR> lists the page shown as F1, then every completed result of the subject not folded in, oldest first.
 */
import { exampleOf, type Example } from "./example";
import { useEffect, useMemo, useState } from "react";
import { ACTIONS } from "./config";
import { artifactUrl, fileRefOf, fitChannels, fitsObjective, matchesTemplate, parsePrior, rebuildObjective, type ChannelTie, type Prior, type PriorAnswer } from "./bodies";
import { completedBefore } from "./chain";
import { fetchArtifact } from "./api";
import { jobLink, payerName } from "./format";
import {
  allSources,
  candidateFiles,
  countKinds,
  droppedLines,
  lineIdsOf,
  mergeRecord,
  safeHref,
  unaccounted,
  type EditResult,
  type Line,
  type Dropped,
  type ListedSource,
  type Page,
  type PriorLines,
  type RecordRow,
  type SourceJob,
  type SummarySentence,
  type Unaccounted,
  type Verdict,
} from "./page";
import { chainIdOf, contractFromObjective, domainOfId, refFromId, type SubjectRef } from "./subject";
import { isChangesJob, isEditJob, isFailedPage as isFailedDeep, isPageJob, isSourceJob, type Activity } from "./useActivity";
import type { AppLink, Category } from "./page";
import { applyChangeLinks, applySentenceChanges, carriedOf, disputesOf, repairedJobs, lineInFile, type Disputes, type LineScope, type Reworded } from "./changeResult";
import { mergeRepeats, type KnownContract } from "./lookup";
import { dropUnresolvedAnswers, type UnresolvedRef } from "./settle";
import { readDate } from "./dates";
import { tokenNamesOf } from "./keyfacts";
import { countedOf, NOT_READ } from "./counts";
import { historicLines, lineForAddress, originsOf, type HistoricLine, type Origin } from "./addresses";
import { rowPatchListsOf } from "./changeResult";

/**
 * A changes or edit job's own new line as the record shows it now: "<request id>:<id>" while the job is not folded
 * in; once a rebuild carried it forward, the page line that carries it, through that rebuild's from origins or,
 * over several rebuilds, through its permanent address "<job id>:<id>". An answered question keeps its links this way.
 */
export function ownLineNow(a: Activity, id: string, scope: LineScope, byId: Map<string, Line>, origins: Map<string, Origin>): Line | undefined {
  const direct = byId.get(`${a.req.requestId}:${id}`);
  if (direct) return direct;
  if (a.fileHash) {
    const at = lineInFile(a.fileHash, id, scope, (x) => byId.has(x));
    if (at && byId.has(at)) return byId.get(at);
  }
  if (a.jobId) {
    const at = lineForAddress(origins, `${a.jobId}:${id}`);
    if (at && byId.has(at)) return byId.get(at);
  }
  return undefined;
}

/**
 * The page's current Launched fact as a time: the page's own row, then each Key facts patch on it in completion
 * order (a correction replaces it, a remove drops it). Home's Launch date sorts by this.
 */
export function launchedNow(page: { infobox: { label: string; value: string }[] } | null | undefined, after: Activity[]): number | null {
  if (!page) return null;
  const isLaunched = (l: string) => /^launch(?:ed)?(?: date)?$/i.test(l.trim());
  let v: string | null = page.infobox.find((r) => isLaunched(r.label))?.value ?? null;
  const patches = [...rowPatchListsOf(after)].filter(([k]) => isLaunched(k)).flatMap(([, ps]) => ps);
  for (const a of after) for (const p of patches) if (p.job === a) v = p.patch.op === "remove" ? null : p.patch.value;
  return v === null ? null : launchedOf({ infobox: [{ label: "Launched", value: v }] });
}

export interface Accounting {
  /** none: the shown page was not a rebuild from earlier files. */
  state: "none" | "loading" | "done" | "error";
  missing: Unaccounted[];
  files: number;
  error: string;
  /** The dropped list, with each earlier line's text once the earlier files are read. */
  dropped: (Dropped & { ref: string; text: string })[];
  /** The earlier files' line ids, once read: they resolve bare dropped ids for the files to reconsider. */
  read: PriorLines[];
}

/** A summary sentence with the record lines its references name, each resolved in its own scope. */
export interface ShownSentence extends SummarySentence {
  refs: Line[];
  /** Set when a kept reword from a changes job replaced this sentence. */
  rewordedBy?: string;
  /** Set when a kept "This is wrong" from a changes job replaced this sentence with its final_text. */
  correctedBy?: string;
  /** Set when a changes job's patch replaced this sentence: who paid, and the text the page shown had before. */
  updatedBy?: string;
  earlier?: string;
  original?: string;
  /** Every change visitors' jobs made to this sentence since the page was built, newest first. */
  history?: import("./changeResult").SentenceChange[];
  /**
   * The changes job whose kept reword or correction the sentence shows: a later source's affects entry for the new
   * wording is told from an earlier one by it (changeResult.ts sentenceDispute).
   */
  rewordJob?: Activity;
}

/**
 * A kept rewording rests on the lines its own verdict lists (items[].lines), resolved in that job's scope; no
 * dots when it lists none. Other sentences keep their refs.
 */
/**
 * Line `id` of file F<n> of a job's <PRIOR>, as the record shows it now: in the page shown, in a job not folded in,
 * or the line a rebuild carried it into through its from origins (its id may have changed).
 */
export function lineOfFileRef(files: { n: number; hash: string | null }[], n: number, id: string, scope: LineScope, byId: Map<string, Line>): Line | undefined {
  const f = files.find((x) => x.n === n);
  if (!f?.hash) return undefined;
  const found = lineInFile(f.hash, id, scope, (x) => byId.has(x));
  return found ? byId.get(found) : undefined;
}

export function withRewordRefs(summary: Reworded<ShownSentence>[], refsOf: (a: Activity, ids: string[]) => Line[]): ShownSentence[] {
  // The reword's job stays on the sentence shown: without it a later dispute of the new wording could not be ordered.
  return summary.map(({ rewordLines, ...s }) => (s.rewordJob ? { ...s, refs: refsOf(s.rewordJob, rewordLines ?? []) } : s));
}

/** Whether every input of <PRIOR> was read: the chain, the page shown, each result not folded in and each panel answer. */
export interface Snapshot {
  ok: boolean;
  /** Why it is not complete yet, or "" when it is. */
  why: string;
  /** True while reads are still under way; false when one failed and Refresh is the way on. */
  loading: boolean;
}

const completionOrder = (a: Activity, b: Activity) => completedBefore(a.completion!, b.completion!);
const isResult = (a: Activity) => (isPageJob(a.req) || isSourceJob(a.req) || isEditJob(a.req) || isChangesJob(a.req)) && a.state === "completed" && !!a.completion && !a.rejected;
/** Completed jobs whose file says found: false, oldest first. */
export const rejectedOf = (items: Activity[]) =>
  items.filter((a) => a.rejected && a.state === "completed" && a.completion).sort(completionOrder);

/**
 * The objectives of the page shown's lineage: the request that produced it, then the request that produced its F1
 * (the page it was rebuilt from), and so on back. A result any of them took as an input is folded into the page shown,
 * because each page carried its inputs forward into the next.
 */
export function lineageObjectives(done: Activity[], latest: Activity | undefined): string[] {
  const byUrl = new Map(done.filter((a) => isPageJob(a.req) && a.fileHash).map((a) => [artifactUrl(a.fileHash!), a] as const));
  const out: string[] = [];
  const seen = new Set<string>();
  let cur = latest;
  while (cur && !seen.has(cur.req.requestId)) {
    seen.add(cur.req.requestId);
    const o = cur.req.bodyJson?.objective;
    if (typeof o !== "string") break;
    out.push(o);
    const f1 = parsePrior(o).files[0];
    cur = f1 ? byUrl.get(f1.url) : undefined;
  }
  return out;
}

/**
 * True when this result's artifact URL appears in the objective of the request that produced the page shown, or
 * (given its lineage) in the objective of an earlier page that page was rebuilt from.
 */
export function isFoldedInto(a: Activity, latest: Activity | undefined, lineage?: string[]): boolean {
  if (!latest || !a.fileHash || a.req.requestId === latest.req.requestId) return false;
  const objectives = lineage ?? [latest.req.bodyJson?.objective];
  const url = artifactUrl(a.fileHash);
  return objectives.some((o) => typeof o === "string" && o.includes(url));
}

/** The pure part of the model, shared by a subject's page and the home list. */
export interface Core {
  latest: Activity | undefined;
  page: Page | null;
  /** Every completed page, sources and edit result other than the page shown, oldest first. */
  results: Activity[];
  /** Request ids of results folded into the page shown. */
  folded: Set<string>;
  /** Results not folded in (pages, sources, edits), oldest first. */
  unfolded: Activity[];
  /** Completed panel answers the request that produced the page shown did not list in its <PRIOR>. */
  unfoldedAnswers: Activity[];
  /** Sources and edit results not folded in, oldest first: their lines join the record. */
  after: Activity[];
  jobs: SourceJob[];
  /** Where a line of the page, a job or an earlier file is shown now (see changeResult.ts). */
  scope: LineScope;
  sections: { section: string; rows: RecordRow[] }[];
  /** A line folded into another row with the same text: its id and the id of the row that shows it. */
  alias: Map<string, string>;
  /** How many identical lines were shown as one. */
  merged: number;
  /** Links to panel answers the record does not hold: listed under Page upkeep only. */
  unresolved: UnresolvedRef[];
  counts: ReturnType<typeof countKinds>;
  /** Dropped entries of earlier pages whose files a rebuild was not given for space: owed to the next rebuild. */
  carried: CarriedDrop[];
  /** Request ids of completed results that are not read, with the one reason the site gives (counts.ts). */
  notRead: Map<string, string>;
  /** Each record line's permanent address, by the line id it is shown under (addresses.ts). */
  origins: Map<string, Origin>;
  /** Lines of earlier counted pages the page shown no longer carries, by their permanent address (lowercase). */
  historic: Map<string, HistoricLine>;
}

/** The earlier files' line ids of each older page with bare dropped ids, by the request id that produced it. */
export type HistoryReads = Map<string, PriorLines[]>;

/** Every completed result with whether it counts, for a subject's own page: the full files are read there. */
const counting = (items: Activity[]) => countedOf(items);

export function coreOf(items: Activity[], history?: HistoryReads, counted?: Set<string>): Core {
  const judged = counted ? null : counting(items);
  const count = counted ?? judged!.counted;
  const done = items.filter((a) => isResult(a) && count.has(a.req.requestId)).sort(completionOrder);
  const notRead = new Map(items.filter(isResult).filter((a) => !count.has(a.req.requestId)).map((a) => [a.req.requestId, a.notRead ?? judged?.reasons.get(a.req.requestId) ?? NOT_READ] as const));
  // A Deep goal that finished without a readable page leaves the last good page shown; it is no earlier result either.
  const latest = done.filter((a) => isPageJob(a.req) && !isFailedDeep(a)).at(-1);
  const page = latest?.page ?? null;
  const results = done.filter((a) => a !== latest && !isFailedDeep(a));
  const lineage = lineageObjectives(done, latest);
  const folded = new Set(results.filter((a) => isFoldedInto(a, latest, lineage)).map((a) => a.req.requestId));
  const unfolded = results.filter((a) => !folded.has(a.req.requestId));
  const after = unfolded.filter((a) => isSourceJob(a.req) || isEditJob(a.req) || isChangesJob(a.req));
  const jobs: SourceJob[] = after
    .filter((a) => a.sources)
    .map((a) => ({ key: a.req.requestId, data: a.sources!, payer: payerName(a), payerAddr: a.req.payer, jobHref: jobLink(a.jobId, a.req.transactionHash), raised: isChangesJob(a.req), time: a.doneTime ?? null }));
  // A changes result's new lines point at the line they are about; the target row shows what each does to it,
  // also when a rebuild has since carried that line forward under another id.
  // The panel answers the record can name: the rebuild's own A1… and, after them, answers completed since.
  const shownAnswers = shownAnswersOf(items, latest);
  const scope: LineScope = { pageHash: latest?.fileHash ?? null, after, carried: carriedOf(page, latest?.req.bodyJson?.objective), pageAnswers: shownAnswers };
  // Lines with the same text show as one row (see mergeRepeats); counts and filters count it once.
  // A page line's A<n> names an answer of the rebuild that wrote it: it is checked against that rebuild's own
  // Earlier results only, before any later answer is numbered on, so an answer completed since never becomes the
  // evidence of a line that did not cite it. A link to an answer the rebuild was not given settles nothing; Page
  // upkeep lists it. Lines of jobs not folded in (a changes job's links already resolved to the record's
  // numbering by their own answer URLs) are checked against every answer the record names.
  const rebuildAnswers = new Set(parsePrior(latest?.req.bodyJson?.objective).answers.map((a) => a.n));
  const pageIds = new Set((page?.lines ?? []).map((l) => l.id));
  const own = dropUnresolvedAnswers(mergeRecord(page, jobs, page?.domain || domainOfId(items[0]?.req.subject ?? "")), (id, n) => !pageIds.has(id) || rebuildAnswers.has(n));
  const repeats = mergeRepeats(applyChangeLinks(own.sections, scope));
  const known = new Set(shownAnswers.map((a) => a.n));
  const checked = dropUnresolvedAnswers(repeats.sections, known);
  const sections = checked.sections;
  const unresolved = [...own.unresolved, ...checked.unresolved];
  const alias = repeats.alias;
  const merged = repeats.merged;
  const carried = carriedDrops(done.filter((a) => isPageJob(a.req) && a.page), history);
  const origins = originsOf(items, latest);
  const historic = historicLines(items, done.filter((a) => isPageJob(a.req) && a.page), latest, origins);
  return { latest, page, results, folded, unfolded, unfoldedAnswers: unfoldedAnswersOf(items, latest, lineage), after, jobs, scope, sections, alias, merged, unresolved, counts: countKinds(sections), carried, notRead, origins, historic };
}

/** An answer as the record shown numbers it: A<n>, its text, the URL it was listed under, and keys that identify its request. */
export interface ShownAnswer {
  n: number;
  text: string;
  url: string;
  keys: string[];
}
const answerKeys = (a: Activity) => [a.req.transactionHash, a.jobId].filter((k): k is string => typeof k === "string" && k.length > 0);
/** True when a listed answer URL names this panel request (its job link, transaction or job id). */
export const answerUrlIs = (url: string, a: Activity) => !!url && (url === jobLink(a.jobId, a.req.transactionHash) || answerKeys(a).some((k) => url.includes(k)));

/**
 * The panel answers the record shown can name: A1… as the page's rebuild was given them, then every completed panel
 * answer that rebuild did not list (completed after it), numbered on from there. A changes job may compare its new
 * lines with such an answer before any rebuild has listed it; its link then still resolves and settles.
 */
export function shownAnswersOf(items: Activity[], latest: Activity | undefined): ShownAnswer[] {
  const given = parsePrior(latest?.req.bodyJson?.objective).answers;
  const panel = items.filter(isAnswer).sort(completionOrder);
  const out: ShownAnswer[] = given.map((g) => {
    const a = panel.find((p) => answerUrlIs(g.url, p));
    return { n: g.n, text: g.text, url: g.url, keys: a ? answerKeys(a) : [] };
  });
  let n = Math.max(0, ...given.map((g) => g.n));
  for (const a of panel) {
    if (given.some((g) => answerUrlIs(g.url, a))) continue;
    const title = a.req.title || String(a.req.bodyJson?.question ?? "").slice(0, 120);
    out.push({ n: ++n, text: `${title} = ${a.oracle!.answer}, ${a.oracle!.agreed ?? "?"} of ${a.oracle!.panelSize ?? "?"}`, url: jobLink(a.jobId, a.req.transactionHash), keys: answerKeys(a) });
  }
  return out;
}

/** A completed panel request with an answer: one of the A1… a rebuild is given. */
export const isAnswer = (a: Activity) => a.req.action === ACTIONS.oracle && a.state === "completed" && !!a.completion && !!a.oracle?.answer;

/**
 * The usable panel answers the request that produced the page shown did not list in its <PRIOR>, matched by
 * request identity (the answer's job link, transaction or job id in the listed URL). They are results still to fold
 * in: the next rebuild lists them.
 */
export function unfoldedAnswersOf(items: Activity[], latest: Activity | undefined, lineage?: string[]): Activity[] {
  if (!latest) return [];
  const given = (lineage ?? [latest.req.bodyJson?.objective]).flatMap((o) => parsePrior(o).answers);
  const listed = (a: Activity) =>
    given.some((g) => !!g.url && (g.url === jobLink(a.jobId, a.req.transactionHash) || g.url.includes(a.req.transactionHash) || (!!a.jobId && g.url.includes(a.jobId))));
  return items.filter((a) => isAnswer(a) && !listed(a));
}

/**
 * The subject as it fills <SUBJECT>. A chain:address id names its contract. A domain id takes the contract a
 * visitor gave in an earlier request's objective, else the page's main contract when its chain is known.
 */
export function subjectRefFor(id: string, items: Activity[], page: Page | null): SubjectRef {
  const ref = refFromId(id);
  if (!ref.domain) return ref;
  for (const a of [...items].sort((x, y) => (x.req.blockNumber < y.req.blockNumber ? 1 : -1))) {
    const c = contractFromObjective(a.req.bodyJson?.objective, ref.domain);
    if (c) return { ...ref, address: c.address, chainId: c.chainId };
  }
  const main = page?.contracts.find((c) => c.main && /^0x[0-9a-fA-F]{40}$/.test(c.address));
  const chainId = main ? chainIdOf(main.chain) : null;
  return main && chainId !== null ? { ...ref, address: main.address, chainId } : ref;
}

/**
 * The file numbers the page shown's dropped entries came from. "F2:L14" names file F2 of the objective that
 * produced the page shown. A bare "L14" (an older form) names every earlier file that has that id (all of them
 * when the origin is ambiguous), which needs those files read. Without them, bare ids are reported as
 * unresolved so a rebuild waits for the reads rather than leaving their file out.
 */
export function droppedFileNumbers(dropped: Pick<Dropped, "id">[], files?: PriorLines[]): { ns: Set<number>; unresolved: number } {
  const ns = new Set<number>();
  let unresolved = 0;
  for (const d of dropped) {
    const m = /^F(\d+):/i.exec(d.id.trim());
    if (m) ns.add(Number(m[1]));
    else if (!files) unresolved++;
    // Every file that has the id: when two earlier files share it, both are reconsidered rather than neither.
    else for (const n of candidateFiles(d.id, files)) ns.add(n);
  }
  return { ns, unresolved };
}

/** True when the page shown's dropped list has a bare id, whose file only the earlier files' reads can tell. */
export const hasBareDropped = (dropped: Pick<Dropped, "id">[]) => droppedFileNumbers(dropped).unresolved > 0;

/**
 * The files to mark "reconsider dropped lines": the artifact URLs of the files the page shown's dropped entries
 * came from, in file order, each once, leaving out any URL already listed. Pass the earlier files' lines to
 * resolve bare ids.
 */
export function reconsiderFiles(
  dropped: Pick<Dropped, "id">[],
  given: { n: number; url: string; hash: string }[],
  listed: string[] = [],
  files?: PriorLines[],
): string[] {
  const { ns } = droppedFileNumbers(dropped, files);
  const out: string[] = [];
  for (const f of [...given].sort((a, b) => a.n - b.n))
    if (ns.has(f.n) && f.hash && !out.includes(f.url) && !listed.includes(f.url)) out.push(f.url);
  return out;
}

/**
 * Fills <PRIOR> with as much as fits in the 7,900-character objective, in this order: the page shown (F1, always);
 * the results not folded in, newest first; then the files marked reconsider (the files the dropped lines came
 * from), then the newest panel answers in the room left. A rebuild is always offered: whatever does not fit is left
 * out and counted, so Contribute can say so, and stays "Not yet folded in" (or listed as dropped) for the next one.
 * Files are listed in time order: F1, the included results oldest first, then the marked files.
 */
export function fitPrior(
  page: string | null,
  results: { id: string; url: string }[],
  answers: PriorAnswer[],
  measure: (p: Prior) => number,
  reconsider: string[] = [],
): { prior: Prior; included: Set<string>; leftOut: number; answersLeftOut: number; reconsiderLeftOut: number; leftOutIds: string[]; reconsiderLeft: string[]; answersLeft: PriorAnswer[] } {
  const wanted = page ? reconsider.filter((u, i) => u !== page && reconsider.indexOf(u) === i) : [];
  // A result that is also a file to reconsider is listed once, as a result, marked.
  const rs = results.filter((r) => r.url !== page);
  const inRs = new Set<string>();
  const inRc = new Set<string>();
  let as: PriorAnswer[] = [];
  const make = (): Prior => {
    const plain = rs.filter((r) => inRs.has(r.id) && !wanted.includes(r.url)).map((r) => r.url);
    const marked = [...rs.filter((r) => inRs.has(r.id) && wanted.includes(r.url)).map((r) => r.url), ...wanted.filter((u) => inRc.has(u))];
    const files = [...(page ? [page] : []), ...plain];
    return { files, answers: as, ...(marked.length ? { reconsider: marked.filter((u, i) => marked.indexOf(u) === i) } : {}) };
  };
  const fits = () => fitsObjective(measure(make()));
  for (const r of [...rs].reverse()) {
    inRs.add(r.id);
    if (!fits()) inRs.delete(r.id);
  }
  const listedUrls = new Set(rs.filter((r) => inRs.has(r.id)).map((r) => r.url));
  for (const u of wanted) {
    if (listedUrls.has(u) || rs.some((r) => r.url === u)) continue;
    inRc.add(u);
    if (!fits()) inRc.delete(u);
  }
  for (let k = answers.length; k > 0; k--) {
    as = answers.slice(answers.length - k);
    if (fits()) break;
    as = [];
  }
  const prior = make();
  const given = new Set([...prior.files, ...(prior.reconsider ?? [])]);
  return {
    prior,
    included: new Set(inRs),
    leftOut: rs.length - inRs.size,
    answersLeftOut: answers.length - as.length,
    reconsiderLeftOut: wanted.filter((u) => !given.has(u)).length,
    leftOutIds: rs.filter((r) => !inRs.has(r.id)).map((r) => r.id),
    reconsiderLeft: wanted.filter((u) => !given.has(u)),
    answersLeft: answers.slice(0, answers.length - as.length),
  };
}

/**
 * A dropped entry of an earlier page whose file a later rebuild was not given (left out for space). It is still
 * listed as dropped, and its file is reconsidered by the next rebuild.
 */
export interface CarriedDrop {
  url: string;
  id: string;
  why: string;
}

/**
 * Walks the completed pages, oldest first. The dropped entries of each page that name their file (F2:L14) are owed a
 * reconsideration by the next rebuild; one whose file that rebuild's <PRIOR> does not list is carried on until a
 * rebuild lists it. Returns what is still owed after the page shown. Bare ids are resolved only for the page shown.
 */
export function carriedDrops(pages: Activity[], history?: HistoryReads): CarriedDrop[] {
  let carry: CarriedDrop[] = [];
  for (let k = 1; k < pages.length; k++) {
    const prev = pages[k - 1]!;
    const listed = new Set(parsePrior(pages[k]!.req.bodyJson?.objective).files.map((f) => f.url));
    const prevGiven = parsePrior(prev.req.bodyJson?.objective).files;
    const read = history?.get(prev.req.requestId);
    const owed = (prev.page?.dropped ?? []).flatMap((d) => {
      const m = /^F(\d+):(.+)$/i.exec(d.id.trim());
      if (m) {
        const f = prevGiven.find((g) => g.n === Number(m[1]));
        return f && f.hash ? [{ url: f.url, id: m[2]!, why: d.why }] : [];
      }
      // A bare id (older form): every earlier file of that page that has the id, once its files were read.
      if (!read) return [];
      return candidateFiles(d.id, read).flatMap((n) => {
        const f = prevGiven.find((g) => g.n === n);
        return f && f.hash ? [{ url: f.url, id: d.id.trim(), why: d.why }] : [];
      });
    });
    carry = [...carry, ...owed].filter((c, i, all) => !listed.has(c.url) && all.findIndex((x) => x.url === c.url && x.id === c.id) === i);
  }
  return carry;
}

/**
 * The older pages (all but the newest) whose dropped list has a bare id: their earlier files must be read to tell
 * which file each id came from, so it stays listed as dropped and is reconsidered after later rebuilds.
 */
export function historyNeeds(items: Activity[]): { requestId: string; files: { n: number; hash: string }[] }[] {
  const pages = items.filter((a) => isResult(a) && isPageJob(a.req) && a.page).sort(completionOrder);
  return pages.slice(0, -1).flatMap((a) => {
    const files = parsePrior(a.req.bodyJson?.objective).files;
    return hasBareDropped(a.page!.dropped) && files.length ? [{ requestId: a.req.requestId, files: files.map((f) => ({ n: f.n, hash: f.hash })) }] : [];
  });
}

/** One input left out of the next rebuild, named as Activity and Record name it: its file or request link. */
export interface LeftOutItem {
  label: string;
  href: string;
}
/** What did not fit in the next rebuild's objective, said on Contribute. Empty when everything fits. */
export function leftOutText(r: { leftOut: number; answersLeftOut: number; reconsiderLeftOut: number; channelsLeftOut?: number }): string[] {
  const out: string[] = [];
  if ((r.channelsLeftOut ?? 0) > 0) {
    const n = r.channelsLeftOut!;
    out.push(`${n} known channel${n === 1 ? "" : "s"}: the objective names ${n === 1 ? "it" : "them"} by count, and the job reads the full list in the page shown (F1).`);
  }
  if (r.leftOut > 0) out.push(`${r.leftOut} older result${r.leftOut === 1 ? "" : "s"}: ${r.leftOut === 1 ? "it stays" : "they stay"} “Not yet folded in”, and a later rebuild picks ${r.leftOut === 1 ? "it" : "them"} up.`);
  if (r.reconsiderLeftOut > 0)
    out.push(`${r.reconsiderLeftOut} file${r.reconsiderLeftOut === 1 ? "" : "s"} to reconsider: ${r.reconsiderLeftOut === 1 ? "its" : "their"} dropped lines stay listed as dropped, and a later rebuild reconsiders ${r.reconsiderLeftOut === 1 ? "it" : "them"}.`);
  if (r.answersLeftOut > 0) out.push(`${r.answersLeftOut} older panel answer${r.answersLeftOut === 1 ? "" : "s"}.`);
  return out;
}

export type Standing = "shown" | "folded" | "next" | "left-out" | "";
export const STANDING_WORDS: Record<Exclude<Standing, "">, string> = {
  shown: "Shown now",
  folded: "Folded into the page shown",
  next: "Not yet folded in: included in the next rebuild",
  "left-out": "Not yet folded in: left out of the next rebuild for space, which takes the newest first; a later rebuild picks it up",
};

export interface SubjectSummary {
  id: string;
  name: string;
  oneLine: string;
  /** Null while the subject's files have not been read in this browser yet, so no digest exists. */
  counts: ReturnType<typeof countKinds> | null;
  /** True when results arrived after the digest was taken: Home reads the subject's files again. */
  stale?: boolean;
  /** True while there is neither a digest nor read files: Home shows a placeholder row while it reads them. */
  unread?: boolean;
  /** Why its page needs a rebuild, or null. */
  outdated: Outdated;
  /** When the record last changed: the newest completed result's time, else the newest request's. */
  changed: number | null;
  /** When the page shown was built: its page job's completion time, else its request's (About this page's date). */
  built?: number | null;
  /** Where "Recently changed" puts it: changed, or while that time is still being read an estimate from its block. */
  order?: number;
  /** True while the block times of its requests are still being read. */
  waiting?: boolean;
  /** True when its contracts are known here: its files were read, or its digest holds its newest page. */
  indexed?: boolean;
  /** Contracts its requests on the Intake name, for a subject whose own contracts are not known here yet. */
  claimed?: KnownContract[];
  requests: number;
  pending: number;
  hasPage: boolean;
  /** The page's main contract, so the home bar finds a subject by it. */
  main: string;
  /** Every contract the page lists with its chain id, so the home bar and Related find a subject by any of them. */
  contracts: KnownContract[];
  /** The same addresses ranked by how they tie to the subject, for Related (rankedAddresses). */
  ranked?: RankedAddress[];
  /** The page job's checked PNG logo as a data: URL, or null: a letter tile is shown instead. */
  logo: string | null;
  /** The logo file's SHA-256: the digest keeps it, and the logo itself is kept once under that hash. */
  logoHash: string | null;
  /** For a subject with no page: why, in the words Home shows. Null when it has a page. */
  status: FirstPageStatus | null;
  /** Home's card: the page's category, its app link and its first screenshot (the request and slot to read). */
  category?: Category;
  app?: AppLink;
  shot?: CardShot;
  /** Home's card rows and the map (src/graph.ts): present only for a page built with the explorer instructions. */
  glance?: Glance;
  graph?: DigestGraph;
  /** The names and symbols of the tokens its page lists (revision 40), so the header search finds it by a token. */
  tokens?: string[];
  /** Result files (other than the page shown) that could not be read: its counts may be short. */
  incomplete?: number;
  /** Finished results that could not be read when none of its finished page jobs is read (unreadableCount). */
  unreadable?: number;
}

/** A row for a subject whose every finished result is not read: only its id and how many results were not read. */
export function unreadableSummary(id: string, n: number): SubjectSummary {
  return { id, name: id, oneLine: "", counts: null, outdated: null, changed: null, requests: n, pending: 0, hasPage: false, main: "", contracts: [], logo: null, logoHash: null, status: null, unreadable: n };
}

/** A subject with no page: its first page job is pending, was refused (or failed), or found no project. */
export type FirstPageStatus =
  | { kind: "pending" }
  | { kind: "unread" }
  | { kind: "refused"; reason: string }
  | { kind: "failed"; reason: string }
  | { kind: "not-found"; notes: string }
  | { kind: "instructions" }
  | { kind: "none" };

/** The notes a job writes when it could not fetch its instruction file or its hash differed (see templates/rebuild.txt). */
export const isInstructionsUnavailable = (notes: unknown) => typeof notes === "string" && /^\s*instructions unavailable[.\s]*$/i.test(notes);
export const INSTRUCTIONS_UNAVAILABLE = "The job stopped because it could not verify the instructions.";

export function firstPageStatus(list: Activity[]): FirstPageStatus {
  const pages = list.filter((a) => isPageJob(a.req));
  if (pages.some((a) => a.state === "pending")) return { kind: "pending" };
  const last = [...pages].sort((a, b) => (a.req.blockNumber < b.req.blockNumber ? -1 : a.req.blockNumber > b.req.blockNumber ? 1 : 0)).at(-1);
  if (!last) return { kind: "none" };
  const why = (a: Activity) => [a.refusal?.reason, a.refusal?.detail].filter(Boolean).join(": ") || (a.metaPending ? "reading the reason" : "no reason given");
  if (last.state === "refused") return { kind: "refused", reason: why(last) };
  if (last.state === "failed") return { kind: "failed", reason: why(last) };
  // Completed, but its file has not been read here yet: Home reads it for the digest.
  if (last.state === "completed" && last.filesRead === false) return { kind: "unread" };
  if (last.rejected) return isInstructionsUnavailable(last.rejected) ? { kind: "instructions" } : { kind: "not-found", notes: last.rejected };
  // Completed, but its file has not been read (yet): still on its way to a first page.
  return last.state === "completed" && !last.page ? { kind: "pending" } : { kind: "none" };
}

/**
 * How many finished results of a subject could not be read, when it has finished page jobs and none of them is read
 * (every one is marked not read): Home and the page then say so instead of "Reading its record…" or "No page yet".
 * 0 otherwise. `list` is every request of the subject, including those not read.
 */
export function unreadableCount(list: Activity[]): number {
  const pages = list.filter((a) => isPageJob(a.req) && a.state === "completed");
  if (!pages.length || pages.some((a) => !a.notRead)) return 0;
  return list.filter((a) => a.state === "completed" && a.notRead && (isPageJob(a.req) || isSourceJob(a.req) || isEditJob(a.req) || isChangesJob(a.req))).length;
}
/** Each subject's unreadableCount, for the subjects where it is above 0. */
export function unreadableBySubject(items: Activity[]): Map<string, number> {
  const by = new Map<string, Activity[]>();
  for (const a of items) by.set(a.req.subject, [...(by.get(a.req.subject) ?? []), a]);
  const out = new Map<string, number>();
  for (const [id, list] of by) {
    const n = unreadableCount(list);
    if (n) out.set(id, n);
  }
  return out;
}
export const unreadableText = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "result" : "results"} could not be read.`;

/** The words Home shows for a subject with no page. */
export function statusText(s: FirstPageStatus): string {
  switch (s.kind) {
    case "pending":
      return "First page in progress";
    case "unread":
      return "Reading its record…";
    case "refused":
      return `First page refused: ${s.reason}`;
    case "failed":
      return `First page failed: ${s.reason}`;
    case "not-found":
      return `No project found: ${s.notes}`;
    case "instructions":
      return INSTRUCTIONS_UNAVAILABLE;
    default:
      return "No page yet.";
  }
}

/**
 * The small digest the home list keeps per subject (digest.ts stores it in IndexedDB): taken when the subject's page
 * is opened and its files are read, so Home never reads a full page file.
 */
export interface Digest {
  type: "digest";
  /** 7 since it keeps Home's example; older digests are read again. */
  v: 9;
  id: string;
  /** The completed results it was taken from; a different list means newer results exist. */
  sig: string;
  name: string;
  oneLine: string;
  counts: ReturnType<typeof countKinds>;
  logoHash: string | null;
  changed: number | null;
  hasPage: boolean;
  main: string;
  contracts: KnownContract[];
  ranked?: RankedAddress[];
  /** Why there is no page, when the files said so (found: false). */
  status: FirstPageStatus | null;
  /** Completed results and panel answers not folded into the page shown, when it was taken. */
  unfolded: number;
  /** Result files other than the page shown that could not be read: counts may be short; read again next visit. */
  failedReads: number;
  /** The page's logo: none advertised, read and kept, or advertised but its read failed (read again next visit). */
  logo: "none" | "ok" | "failed";
  /** The request that produced the page shown: Home compares its objective with the current template. */
  pageReq: string | null;
  /** 2 once the digest carries Home's card fields (category, app, shot, glance.answered); an older digest is read again once. */
  card?: 1 | 2;
  category?: Category;
  app?: AppLink;
  shot?: CardShot;
  glance?: Glance;
  graph?: DigestGraph;
  tokens?: string[];
  /** Three lines of this record that state one fact, for Home's example; null when it has none. */
  example: Example | null;
  /** How many questions are open now (questionsOf: the page shown, less those a counted changes job closed): Home's Most open questions. Unknown in a digest of an older shape. */
  open?: number;
  /** The Launched fact as a time, or null when the page has none (Home's Launch date). */
  launched?: number | null;
  /**
   * Completed results of the subject a full read left out (they do not count): the scan alone cannot tell, so Home
   * leaves them out of its figures and of what the digest is compared with.
   */
  uncounted?: string[];
}

/** The first screenshot a card shows: the page request that wrote it and its slot. */
export interface CardShot {
  req: string;
  slot: number;
  /** Every listed slot the job declared, in order: a card tries the next when one cannot be read (revision 42). */
  slots?: number[];
  /** The page's listed file and sha256 per slot, when it gives them (a goal page's images are read only then). */
  files?: { slot: number; file: string; sha256: string }[];
}
/** Home's three card rows from page.answers: who controls it and what it is built on, as written ("Not checked yet." kept). */
export interface Glance {
  controlled?: string;
  /** who_controls_it.short alone: a card shows "In charge" only with it, never a sentence cut short (revision 44). */
  controlledShort?: string;
  builtOn?: string;
  /** built_on.short only (revision 47): the Table's Built on shows names, never a sentence. */
  builtOnShort?: string;
  /** The first good_to_know sentence (revision 39), for Home's card strip. */
  good?: string;
  /** Which of the three answers the page gives (clean-up pass): "Needs a rebuild" is worked out from it (src/facts.ts). */
  answered?: AnswerKey[];
}
/** What the map and Used by need of a page: its things, links and contracts as graph ids. */
export interface DigestGraph {
  things: Thing[];
  links: Link[];
  contracts: string[];
  controlUnknown: boolean;
}
/** A page's graph part, or undefined when it gives no answers, things or links. */
/** A page's listed chain and address pairs as graph contract ids. */
export const graphContracts = (page: Pick<Page, "contracts">): string[] =>
  page.contracts.map((c) => contractId(c.address, chainIdOf(c.chain))).filter((x): x is string => !!x);
export function graphOf(page: Page): DigestGraph | undefined {
  if (!page.links?.length && !page.answers) return undefined;
  const contracts = graphContracts(page);
  return { things: page.things ?? [], links: page.links ?? [], contracts, controlUnknown: isNotChecked(page.answers?.who_controls_it?.text) };
}
/** The card fields of a page: category, app and the first listed screenshot whose slot the job declared. */
export function cardOf(page: Page | null | undefined, latest: Pick<Activity, "req"> | undefined, pics?: Pick<Activity, "req" | "pictures">): Pick<SubjectSummary, "category" | "app" | "shot" | "glance" | "graph" | "tokens"> {
  if (!page) return {};
  // Pictures from the newest pictures job win over the page's own (revision 47), on the card as on the page.
  const fromPics = !!pics?.pictures?.screenshots.length;
  const shotReq = fromPics ? pics : latest;
  const usable = declaredShots(fromPics ? pics!.pictures!.screenshots : page.screenshots, shotReq?.req.kind);
  const first = usable[0];
  const a = page.answers;
  const good = page.goodToKnow?.[0]?.text;
  const answered = ANSWER_KEYS.filter((k) => !!a?.[k]);
  const glance: Glance | undefined = a || good ? { answered, ...(a?.who_controls_it ? { controlled: a.who_controls_it.short || a.who_controls_it.text } : {}), ...(a?.who_controls_it?.short?.trim() ? { controlledShort: a.who_controls_it.short.trim() } : {}), ...(a?.built_on ? { builtOn: a.built_on.short || a.built_on.text } : {}), ...(a?.built_on?.short?.trim() ? { builtOnShort: a.built_on.short.trim() } : {}), ...(good ? { good } : {}) } : undefined;
  const graph = graphOf(page);
  const tokens = tokenNamesOf(page);
  return {
    ...(page.category ? { category: page.category } : {}),
    ...(page.app ? { app: page.app } : {}),
    ...(first && shotReq ? { shot: { req: shotReq.req.requestId, slot: first.slot, ...(usable.length > 1 ? { slots: usable.map((s) => s.slot) } : {}), ...(usable.some((s) => s.sha256) ? { files: usable.filter((s) => s.sha256).map((s) => ({ slot: s.slot, file: s.file, sha256: s.sha256! })) } : {}) } } : {}),
    ...(glance ? { glance } : {}),
    ...(graph ? { graph } : {}),
    ...(tokens.length ? { tokens } : {}),
  };
}

/** The completed page, sources, edit and changes results and panel answers of a subject, as one string: what a digest was taken from. */
export const resultSig = (list: Activity[]) =>
  list
    .filter((a) => (isPageJob(a.req) || isSourceJob(a.req) || isEditJob(a.req) || isChangesJob(a.req) || a.req.action === ACTIONS.oracle) && a.state === "completed")
    .map((a) => a.req.requestId.toLowerCase())
    .sort()
    .join(",");

/**
 * The digest of a subject whose files were read; null while any of them is unread, or when the newest page file
 * itself could not be read (that is not a subject without a page). A failed read of another result file does not
 * hold the page back: the digest is written with failedReads, and Home reads those files again.
 */
export function digestOf(id: string, list: Activity[], uncounted: string[] = []): Digest | null {
  if (list.some((a) => a.filesRead === false)) return null;
  const core = coreOf(list);
  if (core.latest && !core.page) return null;
  const s = summaryOf(id, list, core);
  const failedReads = list.filter((a) => a !== core.latest && a.sourcesError).length;
  const logo = core.page?.logo ? (s.logoHash ? "ok" : "failed") : "none";
  const example = core.page ? exampleOf(core.sections.flatMap((x) => x.rows.map((r) => r.line))) : null;
  return { type: "digest", v: 9, open: core.page ? questionsOf(list, core.latest).open.length : 0, launched: launchedNow(core.page, core.after), example, id, sig: resultSig(list), name: s.name, oneLine: s.oneLine, counts: s.counts!, logoHash: s.logoHash, changed: s.changed, hasPage: s.hasPage, main: s.main, contracts: s.contracts, ranked: s.ranked ?? [], status: s.status, unfolded: core.page ? unfoldedCount(core) : 0, pageReq: core.page ? core.latest?.req.requestId ?? null : null, failedReads, logo, ...(uncounted.length ? { uncounted } : {}), card: 2, ...cardOf(core.page, core.latest, newestPictures(list, id)) };
}

/** The Launched fact of a page as a time: its first full date, month and year, or year; null without one. */
export function launchedOf(page: { infobox: { label: string; value: string }[] } | null | undefined): number | null {
  const v = page?.infobox.find((r) => /^launch(?:ed)?(?: date)?$/i.test(r.label.trim()))?.value ?? "";
  if (!v) return null;
  const iso = /\b((?:19|20)\d{2})-(\d{2})(?:-(\d{2}))?\b/.exec(v);
  if (iso) return Date.UTC(+iso[1]!, +iso[2]! - 1, iso[3] ? +iso[3] : 1);
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const md = /\b(?:(\d{1,2})\s+)?(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(?:(\d{1,2}),?\s+)?((?:19|20)\d{2})\b/i.exec(v);
  if (md) return Date.UTC(+md[4]!, MONTHS.indexOf(md[2]!.slice(0, 3).toLowerCase()), +(md[1] ?? md[3] ?? 1));
  const y = /\b((?:19|20)\d{2})\b/.exec(v);
  return y ? Date.UTC(+y[1]!, 0, 1) : null;
}

/** Results and panel answers still to fold into the page shown: the number the out-of-date note gives. */
export const unfoldedCount = (core: Pick<Core, "unfolded" | "unfoldedAnswers">) =>
  // A changes job whose patches repaired every part it disputes leaves the page current; the rebuild still folds it in.
  // So does one whose disputes a later job's patches repaired (the earlier dispute is superseded).
  ((repaired) => core.unfolded.filter((a) => !repaired.has(a)).length)(repairedJobs(core.unfolded)) + core.unfoldedAnswers.length;

/** Why a subject's digest should be read again on this visit although nothing new completed: a read that failed. */
export const needsRetry = (d: Digest | undefined) => !!d && (d.failedReads > 0 || d.logo === "failed" || (d.hasPage && d.card !== 2));

/** An address and the chain written right after it ("0x… on Base", "0x… Ethereum"), else the fallback chain. */
const ADDRESS_AT = /(0x[0-9a-fA-F]{40})\b(?:\)?,?\s+(?:on\s+)?([A-Za-z][A-Za-z]*(?: [A-Za-z]+)?))?/g;
function addressesIn(text: string, fallback: number | null): KnownContract[] {
  const out: KnownContract[] = [];
  for (const m of text.matchAll(ADDRESS_AT)) out.push({ address: m[1]!.toLowerCase(), chainId: (m[2] ? chainIdOf(m[2]) : null) ?? fallback });
  return out;
}
/** The chain a proof's re-run steps name ("Chain 1, block …", "On Ethereum mainnet (chain ID 1)", "On Base"). */
function rerunChain(rerun: string): number | null {
  const n = /chain(?:\s*id)?\s*(\d{1,12})/i.exec(rerun);
  if (n) return Number(n[1]);
  const on = /\bon ([A-Z][A-Za-z]+(?: [A-Za-z]+)?)/.exec(rerun);
  return on ? chainIdOf(on[1]!) : null;
}

/**
 * Every address a subject's record names, with its chain: the page's contracts and main contract, every address in
 * Key facts (values, entries, parts) and every address a proof line's text or re-run steps use. Related, the home
 * bar and lookups find a subject by any of them on the same chain. An address with no chain written beside it takes
 * the main contract's chain.
 */
export function recordAddresses(page: Page | null): KnownContract[] {
  if (!page) return [];
  const mainChain = page.contracts.find((c) => c.main || c.address.toLowerCase() === page.main.toLowerCase())?.chain;
  const fallback = mainChain ? chainIdOf(mainChain) : page.contracts.length ? chainIdOf(page.contracts[0]!.chain) : null;
  const out: KnownContract[] = page.contracts.filter((c) => /^0x[0-9a-fA-F]{40}$/.test(c.address)).map((c) => ({ address: c.address.toLowerCase(), chainId: chainIdOf(c.chain) }));
  if (/^0x[0-9a-fA-F]{40}$/.test(page.main)) out.push({ address: page.main.toLowerCase(), chainId: fallback });
  for (const r of page.infobox) {
    for (const t of [r.value, ...r.values, ...(r.entries ?? []).map((e) => `${e.name} ${e.text ?? ""}`)]) out.push(...addressesIn(t, fallback));
    for (const it of r.items ?? []) {
      if (/^0x[0-9a-fA-F]{40}$/.test(it.address)) out.push({ address: it.address.toLowerCase(), chainId: (it.chain ? chainIdOf(it.chain) : null) ?? fallback });
      out.push(...addressesIn(`${it.name} ${it.text}`, fallback));
    }
  }
  for (const l of page.lines) if (l.kind === "proof") { const c = rerunChain(l.rerun) ?? fallback; out.push(...addressesIn(l.text, c), ...addressesIn(l.rerun, c).map((a) => ({ ...a, chainId: c }))); }
  const seen = new Set<string>();
  return out.filter((c) => { const k = `${c.chainId}:${c.address}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** How strongly a record ties an address to its subject: 3 its own contract, 2 a Key facts value, 1 a proof's checked contract. */
export interface RankedAddress extends KnownContract {
  tier: 1 | 2 | 3;
}

/** The contract a proof's re-run queries: after "cast call", a JSON "to", or eth_getLogs "address"/"on". */
const CHECKED = /(?:cast call\s+|"to"\s*:\s*"|\baddress\s+|\bon\s+)(0x[0-9a-fA-F]{40})(?![0-9a-fA-F])/g;

/**
 * Every address a subject's record names, ranked for Related: the page's own contracts and main contract first, then
 * Key facts addresses, then the contract a proof line runs its check against. Addresses a proof only mentions (an
 * argument, a pool's other token) are left out: they name another project's contract, not this subject's.
 */
export function rankedAddresses(page: Page | null): RankedAddress[] {
  if (!page) return [];
  const best = new Map<string, RankedAddress>();
  const put = (a: KnownContract, tier: 1 | 2 | 3) => {
    const k = `${a.chainId}:${a.address}`;
    const have = best.get(k);
    if (!have || have.tier < tier) best.set(k, { ...a, tier });
  };
  const mainChain = page.contracts.find((c) => c.main || c.address.toLowerCase() === page.main.toLowerCase())?.chain;
  const fallback = mainChain ? chainIdOf(mainChain) : page.contracts.length ? chainIdOf(page.contracts[0]!.chain) : null;
  for (const c of page.contracts) if (/^0x[0-9a-fA-F]{40}$/.test(c.address)) put({ address: c.address.toLowerCase(), chainId: chainIdOf(c.chain) }, 3);
  if (/^0x[0-9a-fA-F]{40}$/.test(page.main)) put({ address: page.main.toLowerCase(), chainId: fallback }, 3);
  for (const r of page.infobox) {
    for (const t of [r.value, ...r.values, ...(r.entries ?? []).map((e) => `${e.name} ${e.text ?? ""}`)]) for (const a of addressesIn(t, fallback)) put(a, 2);
    for (const it of r.items ?? []) {
      if (/^0x[0-9a-fA-F]{40}$/.test(it.address)) put({ address: it.address.toLowerCase(), chainId: (it.chain ? chainIdOf(it.chain) : null) ?? fallback }, 2);
      for (const a of addressesIn(`${it.name} ${it.text}`, fallback)) put(a, 2);
    }
  }
  for (const l of page.lines) {
    if (l.kind !== "proof") continue;
    const c = rerunChain(l.rerun) ?? fallback;
    for (const m of l.rerun.matchAll(CHECKED)) put({ address: m[1]!.toLowerCase(), chainId: c }, 1);
  }
  return [...best.values()];
}

function summaryOf(id: string, list: Activity[], core = coreOf(list)): SubjectSummary {
  const doneTimes = list.filter((a) => a.state === "completed").map((a) => a.doneTime ?? a.time ?? 0);
  const anyTimes = list.map((a) => a.time ?? 0);
  const waiting = list.some((a) => a.metaPending && !(a.state === "completed" ? a.doneTime : a.time));
  const changed = waiting ? null : Math.max(0, ...(doneTimes.length ? doneTimes : anyTimes)) || null;
  return {
    id,
    name: core.page?.name || id,
    oneLine: core.page?.oneLine ?? "",
    counts: core.counts,
    changed,
    built: core.page ? core.latest?.doneTime ?? core.latest?.time ?? null : null,
    ...(waiting ? { waiting } : {}),
    requests: list.length,
    pending: list.filter((a) => a.state === "pending").length,
    hasPage: !!core.page,
    main: core.page?.main ?? "",
    contracts: recordAddresses(core.page),
    ranked: rankedAddresses(core.page),
    // A cached row's logo is shown only while its page, parsed by this version, still names an icon source: a share
    // banner saved by an earlier read (isShareImage) gives the letter tile.
    logo: pictureLogoOf(core.page, core.latest, newestPictures(list, id)).url,
    logoHash: pictureLogoOf(core.page, core.latest, newestPictures(list, id)).hash,
    status: core.page ? null : firstPageStatus(list),
    ...cardOf(core.page, core.latest, newestPictures(list, id)),
    outdated: outdatedOf(core),
    incomplete: list.filter((a) => a !== core.latest && a.sourcesError).length,
  };
}

/** The out-of-date note from a digest: its unfolded count, else the producing request's objective against the template. */
export function digestOutdated(d: Digest, list: Activity[]): Outdated {
  if (!d.hasPage || !d.pageReq) return null;
  const req = list.find((a) => a.req.requestId === d.pageReq);
  // Revision 24: only older instructions flag a page (Page upkeep and the home filter); applied results never do.
  return outdated(0, !!req && !matchesTemplate(req.req.bodyJson?.objective));
}

/**
 * One entry per subject found on chain, newest change first. A subject whose files were read here is summarised
 * from them. Otherwise its stored digest gives name, one_line, counts and logo (marked stale when newer results
 * exist); with no digest it is listed by its id until its page is opened. A subject with no page is listed with its
 * first page's state: in progress, refused (with the reason) or no project found (with the job's notes).
 */
export function subjectSummaries(items: Activity[], digests: Map<string, Digest> = new Map(), logos: Map<string, string> = new Map()): SubjectSummary[] {
  const by = new Map<string, Activity[]>();
  for (const a of items) by.set(a.req.subject, [...(by.get(a.req.subject) ?? []), a]);
  const at = blockClock(items);
  const out = [...by].map(([id, scanned]): SubjectSummary => {
    const list = countedBy(digests.get(id), scanned);
    const read = summaryOf(id, list);
    const own: SubjectSummary = { ...read, order: read.changed ?? at(list) };
    if (!list.some((a) => a.filesRead === false)) return { ...own, indexed: true };
    const d = digests.get(id);
    const indexed = isIndexed(d, list);
    const known = indexed ? { indexed } : { indexed, claimed: claimedContracts(id, list) };
    if (!d) return { ...own, ...known, counts: own.hasPage ? own.counts : null, unread: !own.hasPage, outdated: null };
    return {
      ...own,
      ...known,
      name: d.name || id,
      oneLine: d.oneLine,
      counts: d.counts,
      stale: !isCurrent(d, list),
      hasPage: d.hasPage,
      main: d.main,
      contracts: d.contracts,
      ranked: d.ranked ?? [],
      logo: d.logoHash ? logos.get(d.logoHash) ?? null : null,
      logoHash: d.logoHash,
      built: builtOf(d, list) ?? own.built ?? null,
      status: d.hasPage ? null : d.status && isCurrent(d, list) ? d.status : own.status,
      category: d.category,
      app: d.app,
      shot: d.shot,
      ...(d.glance ? { glance: d.glance } : {}),
      ...(d.graph ? { graph: d.graph } : {}),
      ...(d.tokens?.length ? { tokens: d.tokens } : own.tokens?.length ? { tokens: own.tokens } : {}),
      outdated: digestOutdated(d, list),
      incomplete: d.failedReads,
    };
  });
  return out.sort((a, b) => (b.order ?? 0) - (a.order ?? 0) || a.id.localeCompare(b.id));
}

/** The date About this page shows for a digest's page: its producing request's completion time, else its request's. */
export function builtOf(d: Pick<Digest, "hasPage" | "pageReq">, list: Pick<Activity, "req" | "doneTime" | "time">[]): number | null {
  if (!d.hasPage || !d.pageReq) return null;
  const a = list.find((x) => x.req.requestId === d.pageReq);
  return a ? a.doneTime ?? a.time ?? null : null;
}

/** A completed job's or request's place in time from its block alone, set by any request whose block time is known. */
function blockClock(items: Activity[]): (list: Activity[]) => number {
  const anchor = items.find((a) => a.time && a.req.blockNumber);
  const b0 = Number(anchor?.req.blockNumber ?? 0);
  const t0 = anchor?.time ?? 0;
  return (list) => {
    const done = list.filter((a) => a.state === "completed" && a.completion);
    const block = Math.max(0, ...(done.length ? done.map((a) => Number(a.completion!.blockNumber ?? 0)) : list.map((a) => Number(a.req.blockNumber ?? 0))));
    return block ? Math.max(1, t0 + (block - b0) * 12_000) : 0;
  };
}

/** Whether a digest holds the contracts of the subject's newest page: nothing completed since, or no newer page job. */
export function isIndexed(d: Digest | undefined, list: Activity[]): boolean {
  const pages = countedBy(d, list).filter((a) => isPageJob(a.req) && a.state === "completed" && !a.notRead);
  if (!pages.length) return true;
  if (!d) return false;
  if (isCurrent(d, list)) return true;
  const newest = pages.reduce((m, a) => (a.completion && m.completion && completedBefore(m.completion, a.completion) < 0 ? a : m));
  return !!d.pageReq && newest.req.requestId === d.pageReq;
}

/** Contracts a domain subject's own requests name ("whose main contract is 0x… on chain 1"), from the Intake alone. */
export function claimedContracts(id: string, list: Activity[]): KnownContract[] {
  const domain = domainOfId(id);
  const out = new Map<string, KnownContract>();
  if (domain)
    for (const a of list) {
      const c = contractFromObjective(a.req.bodyJson?.objective, domain);
      if (c) out.set(`${c.chainId}:${c.address.toLowerCase()}`, { address: c.address.toLowerCase(), chainId: c.chainId });
    }
  return [...out.values()];
}

/**
 * Whether a digest's figures are the subject's current ones: it was taken from exactly the results the scan lists. A
 * digest taken before newer results, or of an older shape, gives figures that await an update.
 */
export const isCurrent = (d: Digest | undefined, list: Activity[]): boolean => !!d && d.sig === resultSig(countedBy(d, list));

/** A subject's scanned requests without the results its digest says a full read left out. */
export function countedBy(d: Digest | undefined, list: Activity[]): Activity[] {
  if (!d?.uncounted?.length) return list;
  const out = new Set(d.uncounted);
  return list.filter((a) => !out.has(a.req.requestId.toLowerCase()));
}

/** The completed results of a subject among `all` that a full read (`read`) left out: what uncounted holds. */
export function leftOut(all: Activity[], read: Activity[]): string[] {
  const kept = new Set(resultSig(read).split(","));
  return resultSig(all).split(",").filter((x) => x && !kept.has(x));
}

export interface RecordModel {
  subject: SubjectRef;
  /** Open questions with ids that never change, and every question ever listed (questions.ts). */
  questions: QuestionState;
  /** Each record line's permanent address, by the id the record shows it under (addresses.ts). */
  origins: Map<string, Origin>;
  /** Lines of earlier counted pages the page shown no longer carries, by their permanent address (lowercase). */
  historic: Map<string, HistoricLine>;
  latest: Activity | undefined;
  /** The newest completed job whose file said found: false, with its notes; shown on Overview when there is no page. */
  rejected: Activity | undefined;
  page: Page | null;
  pageHash: string | null;
  via: { jobId: string | null; path: string } | null;
  error: string | null;
  /** Ready once the chain was read and the page, if there is one, has loaded or failed. */
  ready: boolean;
  channels: { url: string; tie: "strong" | "linked" | "weak" | "none" }[];
  main: string;
  /** Completed sources and edit results not folded in, oldest first. */
  after: Activity[];
  /** Why the page shown needs a rebuild, or null. */
  outdated: Outdated;
  jobs: SourceJob[];
  /** The newest accepted edit shown as the summary, if any. */
  edit: { activity: Activity; result: EditResult; key: string } | null;
  summary: ShownSentence[];
  /** Resolves a page line id (infobox, links) to the record line it names. */
  resolve: (id: string) => Line | undefined;
  /** The record lines an edit's verdict or accepted sentence cites, resolved in the scope that supplied them. */
  editRefs: (a: Activity, ids: string[], verdict: Verdict | null) => Line[];
  /** Shown now, folded in, or not yet folded in, for a completed result. */
  standing: (a: Activity) => Standing;
  snapshot: Snapshot;
  prior: Prior;
  /** Where a line of the page, a job or an earlier file is shown now. */
  scope: LineScope;
  /** Every completed result not folded in that has a file, oldest first, and the panel answers: a changes job fits its own <PRIOR> from them. */
  results: { id: string; url: string }[];
  answers: PriorAnswer[];
  /** How many results not folded in were left out of <PRIOR> to fit in 7,900 characters, and panel answers. */
  leftOut: number;
  answersLeftOut: number;
  /** Files to reconsider that did not fit in <PRIOR>: their dropped lines stay listed as dropped. */
  reconsiderLeftOut: number;
  /** Dropped entries of earlier pages whose files the last rebuild was not given: still listed as dropped, owed to the next. */
  carried: CarriedDrop[];
  /** The known channels a rebuild or changes objective lists, and how many more it names only by count (see fitChannels). */
  promptChannels: { list: ChannelTie[]; more: number };
  channelsLeftOut: number;
  /** Each result, file to reconsider and panel answer left out of the next rebuild, by its file or request link. */
  leftOutItems: LeftOutItem[];
  panel: Activity[];
  /** Panel answers A1... as the shown rebuild was given them. */
  answerRef: (target: string) => { text: string; activity: Activity | undefined } | null;
  accounting: Accounting;
  sections: { section: string; rows: RecordRow[] }[];
  /** A line folded into a row with the same text, mapped to that row's id. */
  alias: Map<string, string>;
  /** How many identical lines were shown as one. */
  merged: number;
  /** Links to panel answers the record does not hold: listed under Page upkeep only. */
  unresolved: UnresolvedRef[];
  /** A line's earlier origin ("F2:L14") in words: the job that wrote it, its payer and date. No ids. */
  fromOrigin: (ref: string) => string;
  /** The wallet whose changes request first wrote a line carried over from these origins ("F2:L14"), if any. */
  changesPayerOf: (from: string[], written?: { jobId: string | null } | null) => { name: string; address: string } | null;
  /** When the job that wrote an earlier line ("F2:L14") completed (unix seconds), or null when unknown. */
  fromTime: (ref: string) => number | null;
  /** The newest page job for this subject that has not completed yet: while it runs, Rebuild is not offered. */
  pendingRebuild: Activity | null;
  sourceList: ListedSource[];
  counts: ReturnType<typeof countKinds>;
  /** What the affects lists of changes jobs not yet folded in mark as disputed (see changeResult.ts). */
  disputes: Disputes;
}

/** The page's channels as <CHANNELS> lists them: http(s) URLs only, with their ties. */
export const channelTies = (page: Page | null): ChannelTie[] =>
  (page?.channels ?? []).flatMap((c) => {
    const url = safeHref(c.url);
    return url ? [{ url, tie: c.tie }] : [];
  });

/** The model for one subject. `items` are that subject's requests only. */
const KIND_WORD = (a: Activity) => (isPageJob(a.req) ? "Page" : isSourceJob(a.req) ? "Sources" : isEditJob(a.req) ? "Edit" : "Changes");
const shortFile = (url: string) => {
  const h = /([0-9a-f]{64})$/.exec(url);
  return h ? `file ${h[1]!.slice(0, 10)}…` : url;
};

/** The left-out inputs of a fit, each named by the link Activity and Record use for it. */
export function leftOutItemsOf(fit: { leftOutIds: string[]; reconsiderLeft: string[]; answersLeft: PriorAnswer[] }, unfolded: Activity[]): LeftOutItem[] {
  const results = fit.leftOutIds.flatMap((id) => {
    const a = unfolded.find((x) => x.req.requestId === id);
    return a?.fileHash ? [{ label: `${KIND_WORD(a)} result, ${shortFile(artifactUrl(a.fileHash))}`, href: artifactUrl(a.fileHash) }] : [];
  });
  const files = fit.reconsiderLeft.map((u) => ({ label: `File to reconsider, ${shortFile(u)}`, href: u }));
  const answers = fit.answersLeft.map((x) => ({ label: `Panel answer: ${x.title}`, href: x.url }));
  return [...results, ...files, ...answers];
}

/** The channels a rebuild objective lists, after room for its fixed text and F1. */
export function promptChannelsOf(page: Page | null, pageUrl: string | null, subject: SubjectRef) {
  const f1: Prior = { files: pageUrl ? [pageUrl] : [], answers: [] };
  return fitChannels(channelTies(page), (list, more) => rebuildObjective(f1, subject, list, more).length);
}

export function useRecordModel(items: Activity[] | null, chainError: string | null, subjectId: string): RecordModel {
  // Older pages with bare dropped ids: their earlier files are read so those drops stay listed and owed.
  const needs = useMemo(() => historyNeeds(items ?? []), [items]);
  const [history, setHistory] = useState<{ key: string; state: "loading" | "done" | "error"; reads: HistoryReads; error: string }>({ key: "", state: "done", reads: new Map(), error: "" });
  const needsKey = needs.map((x) => x.requestId).join(",");
  const [historyAttempt, setHistoryAttempt] = useState(0);
  useEffect(() => {
    if (!needs.length) {
      setHistory({ key: "", state: "done", reads: new Map(), error: "" });
      return;
    }
    let live = true;
    setHistory((h) => ({ ...h, key: needsKey, state: "loading", error: "" }));
    Promise.all(
      needs.map(async (x) => {
        const files = await Promise.all(
          x.files.map(async (f): Promise<PriorLines> => {
            if (!f.hash) throw new Error(`F${f.n} is not an artifact address`);
            return { n: f.n, lines: lineIdsOf(await fetchArtifact(f.hash)) };
          }),
        );
        return [x.requestId, files] as const;
      }),
    )
      .then((all) => live && setHistory({ key: needsKey, state: "done", reads: new Map(all), error: "" }))
      .catch((e) => live && setHistory({ key: needsKey, state: "error", reads: new Map(), error: e instanceof Error ? e.message : "An earlier file could not be read" }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsKey, historyAttempt]);
  const historyReady = !needs.length || (history.key === needsKey && history.state === "done");
  const core = useMemo(() => coreOf(items ?? [], historyReady ? history.reads : undefined), [items, history, historyReady]);
  const { latest, page, unfolded, after, jobs, sections, counts, scope } = core;
  const questions = useMemo(() => questionsOf(items ?? [], latest), [items, latest]);
  const pageHash = latest?.fileHash ?? null;
  const via = latest?.via ?? null;
  const error = latest && !page ? latest.sourcesError ?? "The page could not be read" : null;
  const ready = items !== null;
  const subject = useMemo(() => subjectRefFor(subjectId, items ?? [], page), [subjectId, items, page]);

  const edit = useMemo(() => {
    const e = [...after].reverse().find((a) => isEditJob(a.req) && a.edit && a.edit.accepted.length > 0);
    return e ? { activity: e, result: e.edit!, key: e.req.requestId } : null;
  }, [after]);

  const panel = useMemo(() => (items ?? []).filter((a) => a.req.action === ACTIONS.oracle && a.state === "completed" && a.completion).sort(completionOrder), [items]);
  const given = useMemo(() => parsePrior(latest?.req.bodyJson?.objective), [latest]);
  const [accounting, setAccounting] = useState<Accounting>({ state: "none", missing: [], files: 0, error: "", dropped: [], read: [] });
  const results = useMemo(() => unfolded.filter((a) => a.fileHash).map((a) => ({ id: a.req.requestId, url: fileRefOf(a.fileHash!, a.writeup) })), [unfolded]);
  const answers = useMemo(() => answersOf(items ?? []), [items]);
  const promptChannels = useMemo(() => promptChannelsOf(page, page && pageHash ? fileRefOf(pageHash, latest?.writeup) : null, subject), [page, pageHash, subject]);
  const fit = useMemo(() => {
    // Bare dropped ids are resolved with the same reads Record's accounting makes.
    const again = [...reconsiderFiles(page?.dropped ?? [], given.files, [], accounting.state === "done" ? accounting.read : undefined), ...core.carried.map((c) => c.url)];
    return fitPrior(page && pageHash ? fileRefOf(pageHash, latest?.writeup) : null, results, answers, (p) => rebuildObjective(p, subject, promptChannels.list, promptChannels.more).length, again);
  }, [results, answers, page, pageHash, subject, given, accounting, core, promptChannels]);

  const sourceList = useMemo(() => allSources(page, jobs), [page, jobs]);
  const byId = useMemo(() => new Map(sections.flatMap((s) => s.rows.flatMap((r) => [r, ...(r.same ?? [])].map((x) => [x.line.id, x.line] as const)))), [sections]);
  const disputes = useMemo(() => disputesOf(scope, (x) => byId.has(x)), [scope, byId]);
  // Page lines keep their own ids; lines of a sources or edit job are "<request id>:<id>" (see mergeRecord).
  const resolve = (id: string) => byId.get(id.trim());

  /**
   * An edit's references, each in its own scope. "F2:L14" is line L14 of file F2 of the record the edit was
   * given. A bare id is the edit's own new line when the verdict is supported_by_source (or the edit wrote
   * that id and no verdict says otherwise), and a line of the page shown for a supported verdict.
   */
  const editRefs = (a: Activity, ids: string[], verdict: Verdict | null): Line[] => {
    const key = a.req.requestId;
    const own = new Set((a.edit?.data.lines ?? a.changes?.data.lines ?? []).map((l) => l.id));
    const files = parsePrior(a.req.bodyJson?.objective).files;
    const inFile = (n: number, id: string): Line | undefined => lineOfFileRef(files, n, id, scope, byId);
    return ids.flatMap((raw) => {
      const id = raw.trim();
      const q = /^F(\d+):(.+)$/i.exec(id);
      let line: Line | undefined;
      if (q) line = inFile(Number(q[1]), q[2]!);
      else if (verdict === "supported_by_source" || (verdict === null && own.has(id))) line = own.has(id) ? ownLineNow(a, id, scope, byId, core.origins) : undefined;
      // supported: existing lines only. With no such line shown, no dot rather than the edit's own line.
      else line = byId.get(id);
      return line ? [line] : [];
    });
  };
  const written: ShownSentence[] = edit
    ? edit.result.accepted.map((s) => {
        const v = edit.result.sentences.find((x) => (x.corrected || x.text).trim() === s.text.trim() || x.text.trim() === s.text.trim());
        return { ...s, refs: editRefs(edit.activity, s.lines, v ? v.verdict : null) };
      })
    : (page?.summary ?? []).map((s) => ({ ...s, refs: s.lines.flatMap((id) => (byId.has(id.trim()) ? [byId.get(id.trim())!] : [])) }));
  // A kept rewording rests on the lines its own result lists (items[].lines), each in that job's scope.
  // A patch from a changes job then replaces its sentence, resting on the patch's lines in that job's scope.
  const summary: ShownSentence[] = withRewordRefs(applySentenceChanges(written, after), (a, ids) => editRefs(a, ids, null));

  const fromOrigin = (ref: string): string => {
    const m = /^\s*F(\d+):/i.exec(ref);
    const f = m ? given.files.find((x) => x.n === Number(m[1])) : undefined;
    const a = f?.hash ? (items ?? []).find((x) => x.fileHash === f.hash) : undefined;
    if (!a) return "carried over from an earlier version of the page";
    const what = isPageJob(a.req) ? "an earlier page job" : isSourceJob(a.req) ? "a sources job" : isEditJob(a.req) ? "an edit job" : "a changes job";
    return `carried over from ${what} paid by ${payerName(a)}${a.doneTime ? `, ${readDate(String(a.doneTime))}` : ""}`;
  };

  const changesPayerOf = (from: string[], written?: { jobId: string | null } | null): { name: string; address: string } | null => {
    // The line's permanent origin (originsOf) names the job that first wrote it; when it resolves, it decides.
    const first = written?.jobId ? (items ?? []).find((x) => x.jobId?.toLowerCase() === written.jobId!.toLowerCase()) : undefined;
    if (first) return isChangesJob(first.req) ? { name: payerName(first), address: first.req.payer } : null;
    // Else its from references, followed through each earlier page's own prior files (C15: after any number of rebuilds).
    for (const ref of from) {
      const a = changesOriginOf(ref, given.files, items ?? []);
      if (a) return { name: payerName(a), address: a.req.payer };
    }
    return null;
  };

  const fromTime = (ref: string): number | null => firstRecordedOf(ref, given.files, items ?? []);

  const answerRef = (target: string) => {
    const m = /^A(\d+)$/i.exec(target.trim());
    if (!m) return null;
    const a = (scope.pageAnswers ?? given.answers).find((x) => x.n === Number(m[1]));
    if (!a) return null;
    const activity = panel.find((p) => answerUrlIs(a.url, p));
    return { text: a.text ?? "", activity };
  };

  // A failed read is retried when the record is read again (Refresh).
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (accounting.state === "error") setAttempt((n) => n + 1);
    if (history.state === "error") setHistoryAttempt((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);
  useEffect(() => {
    const bare = (page?.dropped ?? []).map((d) => ({ ...d, ref: d.id, text: "" }));
    if (!page || !given.files.length) {
      setAccounting({ state: "none", missing: [], files: 0, error: "", dropped: bare, read: [] });
      return;
    }
    let live = true;
    setAccounting({ state: "loading", missing: [], files: given.files.length, error: "", dropped: bare, read: [] });
    Promise.all(
      given.files.map(async (f): Promise<PriorLines> => {
        if (!f.hash) throw new Error(`F${f.n} is not an artifact address`);
        return { n: f.n, lines: lineIdsOf(await fetchArtifact(f.hash)) };
      }),
    )
      .then((files) => live && setAccounting({ state: "done", missing: unaccounted(page, files), files: files.length, error: "", dropped: droppedLines(page, files), read: files }))
      .catch((e) => live && setAccounting({ state: "error", missing: [], files: given.files.length, error: e instanceof Error ? e.message : "An earlier file could not be read", dropped: bare, read: [] }));
    return () => {
      live = false;
    };
  }, [page, given, attempt]);

  const standing = (a: Activity): Standing => {
    if (!isResult(a) || isFailedDeep(a)) return "";
    if (latest?.req.requestId === a.req.requestId) return "shown";
    if (core.folded.has(a.req.requestId)) return "folded";
    return fit.included.has(a.req.requestId) || !a.fileHash ? "next" : "left-out";
  };

  // <PRIOR> is complete only after a good chain read, the page shown (with its address), every result not
  // folded in and every panel answer have been read. "none" is reserved for a good read that finds nothing.
  const snapshot: Snapshot = (() => {
    if (items === null) return { ok: false, why: "Reading the record from Ethereum…", loading: true };
    if (chainError) return { ok: false, why: `Unable to read the chain: ${chainError}`, loading: false };
    if (latest) {
      if (error) return { ok: false, why: `Unable to read the page shown: ${error}`, loading: false };
      if (!pageHash) return { ok: false, why: "The page shown has no artifact address to give the job.", loading: false };
    }
    const unread = unfolded.find((a) => !a.fileHash);
    if (unread) return { ok: false, why: `Unable to read an earlier result${unread.sourcesError ? `: ${unread.sourcesError}` : ""}`, loading: false };
    if (panel.some((a) => !a.oracle)) return { ok: false, why: "Unable to read a panel answer.", loading: false };
    if (needs.length && !historyReady) {
      if (history.state === "error") return { ok: false, why: `Unable to read the earlier files older dropped lines came from: ${history.error}. Refresh to try again.`, loading: false };
      return { ok: false, why: "Reading the earlier files older dropped lines came from…", loading: true };
    }
    // A bare dropped id names its file only once the earlier files are read; the rebuild waits for that.
    if (page && given.files.length && hasBareDropped(page.dropped)) {
      if (accounting.state === "error") return { ok: false, why: `Unable to read the earlier files the dropped lines came from: ${accounting.error}. Refresh to try again.`, loading: false };
      if (accounting.state !== "done") return { ok: false, why: "Reading the earlier files the dropped lines came from…", loading: true };
    }
    return { ok: true, why: "", loading: false };
  })();

  const channels = channelTies(page);
  return {
    questions,
    subject,
    origins: core.origins,
    historic: core.historic,
    latest,
    rejected: rejectedOf(items ?? []).at(-1),
    page,
    pageHash,
    via,
    error,
    ready,
    channels,
    main: page?.main ?? "",
    after,
    outdated: outdatedOf(core),
    jobs,
    edit,
    summary,
    resolve,
    editRefs,
    standing,
    snapshot,
    prior: fit.prior,
    scope,
    results,
    answers,
    leftOut: fit.leftOut,
    answersLeftOut: fit.answersLeftOut,
    reconsiderLeftOut: fit.reconsiderLeftOut,
    carried: core.carried,
    promptChannels,
    channelsLeftOut: promptChannels.more,
    leftOutItems: leftOutItemsOf(fit, unfolded),
    panel,
    answerRef,
    accounting,
    sections,
    alias: core.alias,
    merged: core.merged,
    unresolved: core.unresolved,
    fromOrigin,
    changesPayerOf,
    fromTime,
    pendingRebuild: pendingRebuildOf(items ?? []),
    sourceList,
    counts,
    disputes,
  };
}

/** The answers of a subject's completed panel requests, as <PRIOR> lists them (A1…). */
export function answersOf(items: Activity[]): PriorAnswer[] {
  return items
    .filter((a) => a.req.action === ACTIONS.oracle && a.state === "completed" && a.completion && a.oracle?.answer)
    .sort(completionOrder)
    .map((a) => ({
      title: a.req.title || String(a.req.bodyJson?.question ?? "").slice(0, 120),
      answer: a.oracle!.answer!,
      agreed: a.oracle!.agreed,
      size: a.oracle!.panelSize,
      url: jobLink(a.jobId, a.req.transactionHash),
    }));
}

/**
 * Why the page shown needs a rebuild: completed results not folded into it yet, or the request that produced it
 * sent an objective other than what templates/rebuild.txt sends now (apart from <PRIOR>). Null when it is current
 * or there is no page.
 */
export type Outdated = { kind: "results"; n: number; format?: boolean } | { kind: "format" } | null;

/** The two reasons, each worked out on its own: results waiting never hide an older format, nor the other way round. */
const outdated = (n: number, format: boolean): Outdated => (n > 0 ? { kind: "results", n, ...(format ? { format: true } : {}) } : format ? { kind: "format" } : null);

export function outdatedOf(core: Pick<Core, "latest" | "page" | "unfolded" | "unfoldedAnswers">): Outdated {
  if (!core.latest || !core.page) return null;
  // Added lines and key-fact fixes already show on the page, so results not folded in never flag it: only a page
  // built with older instructions than the current ones needs a rebuild (Page upkeep and the home filter).
  return matchesTemplate(core.latest.req.bodyJson?.objective) ? null : outdated(0, true);
}

/**
 * What a reader is told about a page that is behind (Overview and home rows): only results not folded in yet,
 * "2 additions not yet merged". Which instruction format built a page is for upkeep only (the "Needs a rebuild"
 * filter, Contribute and Page upkeep, through outdatedText), so an older format alone gives readers no note.
 */
export function readerNoteText(_o: Outdated): string | null {
  // An edit's added lines and fixes show on the page as applied: readers get no "not yet merged" note.
  return null;
}

/** For upkeep: "Out of date: 2 results not folded in", "Out of date: built with an older format", or both. */
export function outdatedText(o: NonNullable<Outdated>): string {
  if (o.kind === "format") return "Out of date: built with an older format";
  const results = `${o.n.toLocaleString("en-US")} result${o.n === 1 ? "" : "s"} not folded in`;
  return o.format ? `Out of date: ${results}; built with an older format` : `Out of date: ${results}`;
}

/** The upkeep line above Rebuild (Contribute's Page upkeep and the Record's): what a rebuild would change. */
export const OLDER_RULES = "Built with older instructions. A rebuild applies the current rules.";
export function upkeepText(o: NonNullable<Outdated>): string {
  if (o.kind === "format") return OLDER_RULES;
  const results = `${o.n.toLocaleString("en-US")} result${o.n === 1 ? "" : "s"} not folded in.`;
  return o.format ? `${results} ${OLDER_RULES}` : `${results} A rebuild folds ${o.n === 1 ? "it" : "them"} in.`;
}

/**
 * The <PRIOR> a rebuild of this subject is given, outside the hook (the home form uses it). ok is false while a
 * result it would list could not be read.
 */
export function planRebuild(items: Activity[], subject: SubjectRef, read?: PriorLines[], history?: HistoryReads) {
  const core = coreOf(items, history);
  const pageHash = core.latest?.fileHash ?? null;
  const unread = core.unfolded.some((a) => !a.fileHash) || (!!core.latest && (!core.page || !pageHash));
  const results = core.unfolded.filter((a) => a.fileHash).map((a) => ({ id: a.req.requestId, url: fileRefOf(a.fileHash!, a.writeup) }));
  const given = parsePrior(core.latest?.req.bodyJson?.objective).files;
  const dropped = core.page?.dropped ?? [];
  // Bare dropped ids need the earlier files read (the subject's page does that); without them, no plan is offered.
  const needsReads = (!read && given.length > 0 && hasBareDropped(dropped)) || (!history && historyNeeds(items).length > 0);
  const again = [...reconsiderFiles(dropped, given, [], read), ...core.carried.map((c) => c.url)];
  const pageUrl = core.page && pageHash ? fileRefOf(pageHash, core.latest?.writeup) : null;
  const ch = promptChannelsOf(core.page, pageUrl, subject);
  const fit = fitPrior(pageUrl, results, answersOf(items), (p) => rebuildObjective(p, subject, ch.list, ch.more).length, again);
  return { ...fit, ok: !unread && !needsReads, needsReads, hasPage: !!core.page, channels: ch.list, moreChannels: ch.more };
}

/** The newest rebuild (page job) of these requests that is still pending, or null. */
export function pendingRebuildOf(items: Activity[]): Activity | null {
  return items.filter((a) => isPageJob(a.req) && a.state === "pending").sort((a, b) => (b.time ?? 0) - (a.time ?? 0))[0] ?? null;
}

/**
 * When a carried-over line was first recorded: "F<n>:<line id>" names the file and its line. The file's job date is
 * the nearest known date; when that job's page still has the line and it was itself carried over (its own from),
 * each of those references is followed through the earlier jobs' own <PRIOR> files, and the earliest date wins.
 * A file or line that cannot be found keeps the nearest date found so far. Pure, for tests.
 */
export function firstRecordedOf(ref: string, files: { n: number; hash: string }[], items: Pick<Activity, "fileHash" | "doneTime" | "page" | "req">[], depth = 0): number | null {
  const m = /^\s*F(\d+):(.+)$/i.exec(ref);
  const f = m ? files.find((x) => x.n === Number(m[1])) : undefined;
  const a = f?.hash ? items.find((x) => x.fileHash === f.hash) : undefined;
  if (!a) return null;
  let best = a.doneTime ?? null;
  const id = m![2]!.trim();
  const line = a.page?.lines.find((l) => l.id === id);
  if (line?.from.length && depth < 32) {
    const prior = parsePrior(a.req.bodyJson?.objective).files;
    for (const r of line.from) {
      const t = firstRecordedOf(r, prior, items, depth + 1);
      if (t !== null && (best === null || t < best)) best = t;
    }
  }
  return best;
}

/**
 * The counted changes job that first wrote a carried-over line ("F<n>:<line id>"), followed back through each earlier
 * page's own <PRIOR> files as firstRecordedOf does; null when the chain reaches no changes job. Pure, for tests.
 */
export function changesOriginOf(ref: string, files: { n: number; hash: string }[], items: Activity[], depth = 0): Activity | null {
  const m = /^\s*F(\d+):(.+)$/i.exec(ref);
  const f = m ? files.find((x) => x.n === Number(m[1])) : undefined;
  const a = f?.hash ? items.find((x) => x.fileHash === f.hash) : undefined;
  if (!a) return null;
  if (isChangesJob(a.req)) return a;
  const line = a.page?.lines.find((l) => l.id === m![2]!.trim());
  if (!line?.from.length || depth >= 32) return null;
  const prior = parsePrior(a.req.bodyJson?.objective).files;
  for (const r of line.from) {
    const found = changesOriginOf(r, prior, items, depth + 1);
    if (found) return found;
  }
  return null;
}

/**
 * Whether a subject has finished page jobs, and whether the last one's result could not be read, from every request
 * of the subject (also those not read). `cached`: the requests come from the browser's cache and the scan for newer
 * blocks has not ended; an older scan cannot show that no page job finished, so `settled` is false until it ends.
 * D10: a subject with a finished page job never offers "Create the page"; one whose result listing or file failed
 * to load says "The page could not be loaded. Try again."
 */
export interface PageJobs {
  /** At least one page job of the subject completed (found a project or not, read or not). */
  finished: boolean;
  /** The newest completed page job's result listing or file could not be read here. */
  loadFailed: boolean;
  /** Whether "no finished page job" can be trusted: the current scan has ended (or one already finished). */
  settled: boolean;
}
export function pageJobsOf(all: Activity[] | null, cached = false): PageJobs {
  // A Deep goal that gave no readable page leaves the page before it standing: it is not "the newest page job".
  const done = (all ?? []).filter((a) => isPageJob(a.req) && a.state === "completed" && !isFailedDeep(a)).sort((a, b) => (a.req.blockNumber < b.req.blockNumber ? -1 : a.req.blockNumber > b.req.blockNumber ? 1 : 0));
  const last = done.at(-1);
  const finished = done.length > 0;
  const loadFailed = !!last && !last.notRead && !last.page && !last.rejected && !!last.sourcesError;
  return { finished, loadFailed, settled: all !== null && (finished || !cached) };
}

/** A subject's request whose result read has settled: read, not to be read, or failed (its lookup gave an error). */
export const readSettled = (a: Activity) => a.filesRead !== false || !!a.notRead || !!a.sourcesError;

/** The explorer pages the map and Used by read: every subject whose page gives a graph part. */
export function graphPages(rows: (Pick<SubjectSummary, "id" | "name" | "graph"> & { oneLine?: string })[]): GraphPage[] {
  return rows.filter((r) => r.graph).map((r) => ({ id: r.id, name: r.name, things: r.graph!.things, links: r.graph!.links, contracts: r.graph!.contracts, controlUnknown: r.graph!.controlUnknown, ...(r.oneLine ? { what: r.oneLine } : {}) }));
}
