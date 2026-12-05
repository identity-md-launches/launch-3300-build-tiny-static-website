import { PAGE_BROKEN, parsablePageJson, parsePictures, type PicturesResult } from "./research";
import { fetchGoalPage, goalIdOf, registerPageMedia } from "./api";
import { DEEP_UNREADABLE } from "./config";
/**
 * Every tagged request, followed to completion from the Intake's events and IMD's public read routes.
 *
 * Loading: the last block scanned and the requests found are kept in IndexedDB. A return visit shows them at once
 * and then scans only newer blocks. Result files (page, lines, edit, logo) are read for the subject whose page is
 * open, and by readSubject, which the home list uses to take a digest of each subject it has none for (digest.ts).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Hex } from "viem";
import { fromStored, loadTaggedRequests, stateOf, getBlockTime, toStored, type Completion, type ScanState, type TaggedRequest } from "./chain";
import { dropOldFileCache, kvGet, kvSet } from "./store";
import { cacheGet, cacheSet, fetchLogo, fetchOracle, fetchResearchPage, fetchResultHash, getIntakeEntry, oracleIdFrom, refusalOf, type OracleRead, type Refusal } from "./api";
import { ACTIONS } from "./config";
import { kindOfRequest, resultFileOf, resultNamesOf } from "./requests";
import { pageShapeError, parseChanges, parseEdit, parseLines, parsePage, rejectionOf, type ChangesResult, type EditResult, type Page, type SourceLines } from "./page";
import { publicClient } from "./reads";
import { domainOfId } from "./subject";
import { countedOf, firstNamedBlock, NOT_READ, notReadText, shapeOf, WHY } from "./counts";

/** The first screenshot a page lists, by slot, with what the page says about it (not its bytes). */
export interface ShotRef {
  slot: number;
  caption: string;
  source: string;
  capturedAt: string;
}

export interface Activity {
  req: TaggedRequest;
  completion?: Completion;
  state: "pending" | "completed" | "refused" | "failed";
  time: number | null;
  ens: string | null;
  jobId: string | null;
  oracle: OracleRead | null;
  /** Reason and detail from GET /intake/1/:tx, for refused or failed requests. */
  refusal: Refusal | null;
  /** A completed source job's lines.json, hash-checked and parsed. */
  sources: SourceLines | null;
  sourcesError: string | null;
  /** A completed edit job's edit.json, hash-checked and parsed. */
  edit: EditResult | null;
  /** A completed changes job's changes.json, hash-checked and parsed. */
  changes?: ChangesResult | null;
  /** SHA-256 of a completed page, sources or edit job's result file: its artifact id, for <PRIOR>. */
  fileHash: string | null;
  /** The page was read from the BEGIN PAGE JSON block of a Deep goal's write-up, whose listed hash is fileHash. */
  writeup?: boolean;
  /** A completed page job's page.json, hash-checked and parsed. */
  page: Page | null;
  /** Where a page file was read: the job id and the route (api.imd.fun or an IPFS gateway). */
  via: { jobId: string | null; path: "api" | "ipfs" | "goal" } | null;
  /**
   * Set when the result file says found: false: the job did not find one real project. Holds its notes. Such a
   * result is never shown as the page, never adds lines and never lists the subject on Home.
   */
  rejected: string | null;
  /** When the result was written: the completion's block time, or null while pending or unknown. */
  doneTime: number | null;
  /**
   * A completed page job's logo file as a data: URL: downloaded from api.imd.fun, checked against its listed
   * SHA-256 and accepted only as a PNG. Null when the job wrote none or it failed a check (see logoError).
   */
  logo?: string | null;
  logoError?: string | null;
  /** The logo file's SHA-256, for the home digest. */
  logoHash?: string | null;
  /**
   * The page's first listed screenshot (page.screenshots[0]), when the job declared that slot as an output: its slot,
   * caption, captured url and time. Its bytes are not read here, so a slow image never holds back the page: the
   * Overview reads them on its own (useFirstShot in src/Record.tsx, fetchShot in src/api.ts).
   */
  shotRef?: ShotRef | null;
  /**
   * True when this request's result files were read (or it has none to read). The home list follows every request
   * without its files; only the open subject's requests are read in full. Undefined counts as read.
   */
  filesRead?: boolean;
  /**
   * Set when the request was not sent through this record's published instructions (src/counts.ts): it is shown in
   * Activity only, with this reason, and never becomes the page, adds lines, sources or counts.
   */
  notRead?: string | null;
  /**
   * True while only the Intake scan is known: its Intake entry, block times and ENS name are still being read. The row
   * is drawn already, and each of them is merged in as it arrives.
   */
  metaPending?: boolean;
  /** A completed pictures job's result (revision 47): its screenshots and logo, each listed with its sha256. */
  pictures?: PicturesResult | null;
  /** A Deep write-up whose page data was broken: the write-up's hash, for the report link in Activity. */
  reportHash?: string | null;
}

export const isSourceJob = (r: TaggedRequest) => r.action === ACTIONS.research && r.kind === "source";
export const isEditJob = (r: TaggedRequest) => r.action === ACTIONS.research && r.kind === "edit";
export const isChangesJob = (r: TaggedRequest) => r.action === ACTIONS.research && r.kind === "changes";
export const isPageJob = (r: Pick<TaggedRequest, "action" | "kind">) => (r.action === ACTIONS.research && r.kind === "add") || isDeepGoal(r);
/** A Deep research goal this site sent (src/requests/deep.ts): read like a page job. */
export const isDeepGoal = (r: Pick<TaggedRequest, "action" | "kind">) => r.action === ACTIONS.goal && r.kind === "deep";
/** A Deep goal that finished but gave no readable page: it never replaces the last good page. */
export const isFailedDeep = (a: Pick<Activity, "req" | "page" | "sourcesError">) => isDeepGoal(a.req) && !a.page && (a.sourcesError === DEEP_UNREADABLE || a.sourcesError === PAGE_BROKEN);
/**
 * A finished page job that gave no readable page: a Deep goal as above, or a single page job whose page data still
 * fails after the one repair (PAGE_BROKEN). It never replaces the last good page, and Activity shows the same plain
 * line and report link for both.
 */
export const isFailedPage = (a: Pick<Activity, "req" | "page" | "sourcesError">) => isFailedDeep(a) || (isPageJob(a.req) && !a.page && a.sourcesError === PAGE_BROKEN);
/**
 * The result file the site reads from this request's finished job, from its request kind's own descriptors
 * (src/requests/); sources and edits, no longer sold, keep theirs. Null when no kind reads a file from it.
 */
export const resultNameOf = (r: Pick<TaggedRequest, "action" | "kind">): string | null => (r.action === ACTIONS.research || kindOfRequest(r) ? resultFileOf(r.kind) : null);

export interface SentTx {
  hash: Hex;
  kind: string;
  action: string;
  at: number;
}

export function sentTxs(): SentTx[] {
  return cacheGet<SentTx[]>("sent") ?? [];
}
export function rememberSent(t: SentTx) {
  cacheSet("sent", [t, ...sentTxs().filter((x) => x.hash !== t.hash)].slice(0, 20));
}

async function ensOf(addr: Hex): Promise<string | null> {
  const key = `ens:${addr.toLowerCase()}`;
  const c = cacheGet<{ name: string | null; at: number }>(key);
  if (c && Date.now() - c.at < 86_400_000) return c.name;
  try {
    const name = await publicClient.getEnsName({ address: addr });
    cacheSet(key, { name: name ?? null, at: Date.now() });
    return name ?? null;
  } catch {
    return null;
  }
}

async function timeOf(r: { blockNumber: bigint }): Promise<number | null> {
  const key = `time:${r.blockNumber}`;
  const c = cacheGet<number>(key);
  if (c) return c;
  const t = await getBlockTime(`0x${r.blockNumber.toString(16)}` as Hex);
  if (t) cacheSet(key, t);
  return t;
}

/**
 * How much of a request to read: false, nothing but its state; "meta", the hashes its job result lists (and a panel
 * answer) but no result file; true, its result files.
 */
export type ReadMode = boolean | "meta";

export async function follow(req: TaggedRequest, completion: Completion | undefined, mode: ReadMode): Promise<Activity> {
  const withFiles = mode === true;
  const state = stateOf(completion);
  const final = state !== "pending";
  const jobKey = `job:${req.requestId}`;
  const whyKey = `why:${req.requestId}`;
  let jobId = cacheGet<string>(jobKey);
  let oracleId: string | null = cacheGet<string>(`oid:${req.requestId}`);
  let refusal: Refusal | null = cacheGet<Refusal>(whyKey);
  const needsWhy = (state === "refused" || state === "failed") && !refusal;
  if (needsWhy || !jobId || (!oracleId && req.action.startsWith("oracle."))) {
    const entry = await getIntakeEntry(req);
    const r = entry?.admission?.result;
    if (r?.jobId) {
      jobId = r.jobId;
      cacheSet(jobKey, jobId);
    }
    oracleId = oracleIdFrom(entry, completion);
    if (oracleId) cacheSet(`oid:${req.requestId}`, oracleId);
    if (state === "refused" || state === "failed") {
      refusal = refusalOf(entry);
      if (refusal && final) cacheSet(whyKey, refusal);
    }
  }
  let oracle: OracleRead | null = null;
  if (mode !== false && req.action.startsWith("oracle.") && oracleId) {
    try {
      oracle = await fetchOracle(oracleId, final);
      jobId ??= oracle.jobId;
    } catch {
      oracle = null;
    }
  }
  let sources: SourceLines | null = null;
  let sourcesError: string | null = null;
  let edit: EditResult | null = null;
  let changes: ChangesResult | null = null;
  let fileHash: string | null = null;
  let writeup = false;
  let page: Page | null = null;
  let via: Activity["via"] = null;
  let rejected: string | null = null;
  let logo: string | null = null;
  let logoError: string | null = null;
  let logoHash: string | null = null;
  let shotRef: ShotRef | null = null;
  let pictures: PicturesResult | null = null;
  let reportHash: string | null = null;
  const name = resultNameOf(req);
  const research = name !== null;
  // The objective is checked before any result byte is read: a job not sent through this record's instructions is
  // never fetched (an older job that a later rebuild may adopt still is: its file hash is what that rebuild lists).
  const shape = research ? shapeOf(req) : null;
  const notRead = shape && !shape.ok && !shape.legacy ? notReadText(shape.why) : null;
  const hasFiles = research && !notRead && state === "completed" && !!completion;
  if (hasFiles && mode === "meta") {
    // Only the hash the job result lists: the gate checks earlier results and channels before any byte is read.
    try {
      fileHash = await fetchResultHash(req, jobId, name);
    } catch (e) {
      sourcesError = e instanceof Error ? e.message : `The ${name} file could not be read`;
    }
  }
  if (hasFiles && withFiles && completion) {
    try {
      const f = isDeepGoal(req) ? await fetchGoalPage(jobId ?? goalIdOf(completion), fetch, (t) => { const why = pageShapeError(t); if (why) throw new Error(why); if (rejectionOf(t) === null) parsePage(t, domainOfId(req.subject), req.subject); }) : await fetchResearchPage(req, completion, jobId, name);
      fileHash = f.hash ?? null;
      writeup = !!f.writeup;
      rejected = name === "pictures" ? null : rejectionOf(f.text);
      if (name === "pictures") {
        pictures = parsePictures(f.text);
        registerPageMedia(req.requestId, { logo: pictures.logo, screenshots: pictures.screenshots });
        if (pictures.logo) try {
          const l = await fetchLogo(req, completion, f.jobId ?? jobId);
          logo = l.url;
          logoHash = l.hash;
        } catch (e) {
          logoError = e instanceof Error ? e.message : "The logo could not be read";
        }
        const first = pictures.screenshots[0];
        if (first) shotRef = { slot: first.slot, caption: first.caption, source: first.url, capturedAt: first.capturedAt };
      } else if (rejected !== null) rejected ||= "The job found no single real project and gave no notes.";
      else if (name === "changes") {
        changes = parseChanges(f.text);
        sources = changes.data;
      } else if (name === "edit") {
        edit = parseEdit(f.text);
        sources = edit.data;
      } else if (name === "page") {
        page = readQuickPage(f.text, req.subject);
        registerPageMedia(req.requestId, page);
        via = { jobId: f.jobId, path: f.path };
        // The logo file is shown only when the page says where it came from (page.logo). A job that found no
        // icon still writes a placeholder PNG to satisfy the declared output, and leaves page.logo out.
        if (page.logo && resultNamesOf(req.kind).includes("logo")) try {
          const l = await fetchLogo(req, completion, f.jobId ?? jobId);
          logo = l.url;
          logoHash = l.hash;
        } catch (e) {
          logoError = e instanceof Error ? e.message : "The logo could not be read";
        }
        // The first screenshot the page lists, named only when the job declared that slot as an output. Its bytes are
        // read by the Overview after the page shows (useFirstShot), never here.
        const first = page.screenshots?.[0];
        if (first && resultNamesOf(req.kind).includes(`shot-${first.slot}`)) shotRef = { slot: first.slot, caption: first.caption, source: first.url, capturedAt: first.capturedAt };
      } else if (name === "lines") sources = parseLines(f.text);
      jobId ??= f.jobId;
    } catch (e) {
      const broken = e instanceof Error && e.message === PAGE_BROKEN;
      // A Deep goal's report is its write-up; a single page job's report is the page file it wrote (its listed hash).
      if (broken) reportHash = (e as { reportHash?: string }).reportHash ?? fileHash ?? null;
      sourcesError = isDeepGoal(req) ? (broken ? PAGE_BROKEN : DEEP_UNREADABLE) : e instanceof Error ? e.message : `The ${name} file could not be read`;
    }
  }
  // A finished goal's id is in its completion uri when the Intake entry gave none: Activity links to the goal.
  if (isDeepGoal(req) && completion) jobId ??= goalIdOf(completion);
  const [time, ens, doneTime] = await Promise.all([timeOf(req), ensOf(req.payer), completion ? timeOf(completion) : Promise.resolve(null)]);
  // A completed panel request's answer is read like a result file: the out-of-date count needs it.
  const hasAnswer = req.action.startsWith("oracle.") && state === "completed" && !!oracleId;
  const read = mode === "meta" ? !hasFiles : !(hasFiles || hasAnswer) || withFiles;
  return { req, completion, state, time, ens, jobId, oracle, refusal, sources, sourcesError, edit, changes, fileHash, ...(writeup ? { writeup } : {}), page, via, rejected, doneTime, logo, logoError, logoHash, shotRef, filesRead: read, notRead, ...(pictures ? { pictures } : {}), ...(reportHash ? { reportHash } : {}) };
}

/**
 * A single page job's page file as a page. The same shape check as a Deep page, after the one repair: JSON that parses
 * but holds no page ("{}", no subject name) cannot make a record and throws PAGE_BROKEN, like JSON that does not parse,
 * so Activity shows the broken-data line with the report link and the last good page stays.
 */
export function readQuickPage(text: string, subject: string): Page {
  if (pageShapeError(parsablePageJson(text).text)) throw new Error(PAGE_BROKEN);
  return parsePage(text, domainOfId(subject), subject);
}

/**
 * A request as the Intake scan alone gives it, at once: its state and whatever this browser has cached of its time,
 * job, payer name and refusal. follow() replaces it when its metadata has been read.
 */
export function scannedActivity(req: TaggedRequest, completion: Completion | undefined): Activity {
  const state = stateOf(completion);
  const research = resultNameOf(req) !== null;
  const shape = research ? shapeOf(req) : null;
  const notRead = shape && !shape.ok && !shape.legacy ? notReadText(shape.why) : null;
  const hasFiles = research && !notRead && state === "completed";
  const hasAnswer = req.action.startsWith("oracle.") && state === "completed";
  const ended = completion ? cacheGet<number>(`time:${completion.blockNumber}`) : null;
  return {
    req, completion, state,
    time: cacheGet<number>(`time:${req.blockNumber}`) ?? null,
    ens: cacheGet<{ name: string | null }>(`ens:${req.payer.toLowerCase()}`)?.name ?? null,
    jobId: cacheGet<string>(`job:${req.requestId}`) ?? null,
    oracle: null,
    refusal: cacheGet<Refusal>(`why:${req.requestId}`) ?? null,
    sources: null, sourcesError: null, edit: null, changes: null, fileHash: null, page: null, via: null, rejected: null,
    doneTime: ended ?? null,
    logo: null, logoError: null, logoHash: null, shotRef: null,
    filesRead: !(hasFiles || hasAnswer),
    notRead,
    metaPending: true,
  };
}

/**
 * The list to show while requests are still being read: each request that has been followed, else what was shown for
 * it before (same state), else what the scan gives. The open subject's requests stay as they were until all are read
 * (`subjectReady`), so its page never flashes back to loading; on a first read they are the scan's. `prev` itself is returned when
 * nothing differs.
 */
export function mergeItems(
  scan: Pick<ScanState, "requests" | "completions">,
  got: Map<string, Activity>,
  prev: Activity[] | null,
  subject: string | null = null,
  subjectReady = false,
  mark: (items: Activity[]) => Activity[] = (x) => x,
): Activity[] {
  const before = new Map((prev ?? []).map((a) => [a.req.requestId, a] as const));
  const held = !!subject && !subjectReady && !!prev?.some((a) => a.req.subject === subject);
  const out = mark(
    scan.requests.flatMap((r): Activity[] => {
      const was = before.get(r.requestId);
      if (held && r.subject === subject) return was ? [was] : [];
      const done = got.get(r.requestId);
      if (done && (r.subject !== subject || subjectReady)) return [done];
      const c = scan.completions.get(r.requestId.toLowerCase());
      return [was && was.state === stateOf(c) ? was : scannedActivity(r, c)];
    }),
  );
  return prev && out.length === prev.length && out.every((a, i) => a === prev[i]) ? prev : out;
}

const SCAN_KEY = "intake";
/** Metadata that arrives close together is merged into the list in one update. */
const MERGE_MS = 50;

export interface ActivityState {
  items: Activity[] | null;
  error: string | null;
  loading: boolean;
  /** A public RPC failed or limited a range and the scan moved on to the next one: "Still reading the chain". */
  retrying: boolean;
  /** True while the items shown come from the browser's cache and the scan for newer blocks has not ended. */
  cached: boolean;
  /** True while some requests show only what the scan gave: their times, names and reasons are still being read. */
  filling: boolean;
  /** Reads Ethereum again; resolves the requests as they are now, or null when it could not be read. */
  reload: () => Promise<Activity[] | null>;
  /**
   * Reads one subject's result files (page, lines, edit, changes and the logo) without opening its page, and returns
   * its requests. What is read is kept, so opening the subject later does not read it again.
   */
  readSubject: (id: string) => Promise<Activity[]>;
}

/**
 * A finished request's read, kept for the visit. A read that failed is not kept: a rejected promise, or a result
 * whose file could not be read (sourcesError), is evicted once it settles, so Try again fetches the file again.
 */
export function memoRead<T extends { sourcesError: string | null }>(memo: Map<string, Promise<T>>, key: string, run: () => Promise<T>): Promise<T> {
  const was = memo.get(key);
  if (was) return was;
  const p = run();
  const evict = () => {
    if (memo.get(key) === p) memo.delete(key);
  };
  p.then((a) => (a.sourcesError ? evict() : undefined), evict);
  memo.set(key, p);
  return p;
}

/**
 * Marks every completed result that does not count (counts.ts: its objective, its earlier results or its channels
 * fail) as not read. The site's pages, sources, counts and home list leave those out; Activity shows why.
 */
export function markNotRead(items: Activity[], opts: { firstNamed?: bigint | null; verdicts?: Map<string, boolean>; reasons?: Map<string, string> } = {}): Activity[] {
  const { counted, reasons } = countedOf(items, opts.firstNamed !== undefined ? { firstNamed: opts.firstNamed } : {});
  const reasonOf = (id: string) => reasons.get(id) ?? opts.reasons?.get(id) ?? NOT_READ;
  return items.map((a) => {
    if (a.notRead || a.state !== "completed" || !(isSourceJob(a.req) || isEditJob(a.req) || isPageJob(a.req) || isChangesJob(a.req))) return a;
    // A full read of its subject already decided this job (verdicts): one found not to count stays out of Home, its
    // totals and digests, even in a light read that cannot check its earlier results.
    if (!a.fileHash && opts.verdicts?.get(a.req.requestId) === false) return { ...a, notRead: opts.reasons?.get(a.req.requestId) ?? NOT_READ };
    if (counted.has(a.req.requestId)) return a;
    // A light read (home list) judges a job whose file is not read yet on its shape.
    if (!a.fileHash && a.filesRead === false) {
      const s = shapeOf(a.req);
      // A job naming no instruction file sent after files existed is never read, light or full.
      if ((s.ok || s.legacy) && reasons.get(a.req.requestId) !== notReadText(WHY.unnamed)) return a;
    }
    return { ...a, notRead: reasonOf(a.req.requestId) };
  });
}

/**
 * Reads the result files of the requests that count, and only those. Starts from requests read in "meta" mode (the
 * hashes their job results list): the gate decides with those, the files of the jobs that count are read, and the gate
 * runs again with the pages read (a channel an earlier page lists), until nothing more counts. A job that does not
 * count never has its file read.
 */
export async function settleReads(items: Activity[], full: (a: Activity) => Promise<Activity>, opts: { firstNamed?: bigint | null; verdicts?: Map<string, boolean>; reasons?: Map<string, string> } = {}): Promise<Activity[]> {
  let cur = items;
  const tried = new Set<string>();
  for (let round = 0; round < 64; round++) {
    const { counted } = countedOf(cur, opts.firstNamed !== undefined ? { firstNamed: opts.firstNamed } : {});
    // A pictures job is read whenever its objective is the site's own (shapeOf): it is no page result and is not gated.
    const todo = cur.filter((a) => a.filesRead === false && !tried.has(a.req.requestId) && (counted.has(a.req.requestId) || (a.req.kind === "pictures" && !a.notRead)) && (a.fileHash || a.sourcesError));
    if (!todo.length) break;
    for (const a of todo) tried.add(a.req.requestId);
    const done = new Map((await Promise.all(todo.map(full))).map((a) => [a.req.requestId, a] as const));
    cur = cur.map((a) => done.get(a.req.requestId) ?? a);
  }
  return markNotRead(cur, opts);
}

/** Records what a full read decided for each result it judged with its file hash. */
export function noteVerdicts(verdicts: Map<string, boolean>, items: Activity[], reasons?: Map<string, string>) {
  for (const a of items) if (a.state === "completed" && a.fileHash && (isSourceJob(a.req) || isEditJob(a.req) || isPageJob(a.req) || isChangesJob(a.req))) {
    verdicts.set(a.req.requestId, !a.notRead);
    if (a.notRead && reasons) reasons.set(a.req.requestId, a.notRead);
  }
}

/** The requests that count or are not results, for every view but Activity. */
export const readable = (items: Activity[]) => items.filter((a) => !a.notRead);

/** `subject`: the subject whose page is open; its requests are read with their result files. */
export function useActivity(subject: string | null = null): ActivityState {
  const [items, setItems] = useState<Activity[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [cached, setCached] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const retry = useRef<number | undefined>(undefined);
  const scan = useRef<ScanState | null>(null);
  const open = useRef<string | null>(subject);
  open.current = subject;
  // Finished requests are followed once per mode; a request still open is followed again on each read.
  const memo = useRef(new Map<string, Promise<Activity>>());
  const followed = useCallback((r: TaggedRequest, c: Completion | undefined, mode: ReadMode) => {
    const state = stateOf(c);
    const key = `${r.requestId}|${state}|${mode}`;
    if (state === "pending") return follow(r, c, mode);
    return memoRead(memo.current, key, () => follow(r, c, mode));
  }, []);
  // What full reads decided, kept for the visit: the light list (Home) leaves out what a full read did not count.
  const verdicts = useRef(new Map<string, boolean>());
  const reasons = useRef(new Map<string, string>());
  const firstNamed = useRef<{ of: ScanState | null; block: bigint | null }>({ of: null, block: null });
  const firstOf = (s: ScanState) => {
    if (firstNamed.current.of !== s) firstNamed.current = { of: s, block: firstNamedBlock(s.requests) };
    return firstNamed.current.block;
  };
  /** A subject's requests read in full: meta first, then only the files of the jobs that count. */
  const readFull = useCallback(async (s: ScanState, reqs: TaggedRequest[], pick: (r: TaggedRequest) => boolean) => {
    const opts = { firstNamed: firstOf(s), verdicts: verdicts.current, reasons: reasons.current };
    const base = await Promise.all(reqs.map((r) => followed(r, s.completions.get(r.requestId.toLowerCase()), pick(r) ? "meta" : false)));
    const out = await settleReads(base, (a) => followed(a.req, a.completion, true), opts);
    noteVerdicts(verdicts.current, out, reasons.current);
    return out;
  }, [followed]);

  /**
   * Draws the list at once from the scan, then merges each request's metadata as it arrives. Resolves as soon as the
   * list is complete for the view: at once on Home, when its files are read for an open subject. One slow answer never
   * holds back the others.
   */
  const build = useCallback(async (): Promise<Activity[] | null> => {
    const s = scan.current;
    if (!s) return null;
    const sub = open.current;
    const opts = { firstNamed: firstOf(s), verdicts: verdicts.current, reasons: reasons.current };
    const got = new Map<string, Activity>();
    let ready = false;
    const list = (prev: Activity[] | null) => mergeItems(s, got, prev, sub, ready, (x) => markNotRead(x, opts));
    const show = () => {
      if (scan.current === s && open.current === sub) setItems(list);
    };
    let due: number | undefined;
    const later = () => {
      due ??= window.setTimeout(() => {
        due = undefined;
        show();
      }, MERGE_MS);
    };
    show();
    for (const r of s.requests)
      if (r.subject !== sub)
        followed(r, s.completions.get(r.requestId.toLowerCase()), false).then(
          (a) => {
            got.set(r.requestId, a);
            later();
          },
          () => undefined,
        );
    if (sub) {
      for (const a of await readFull(s, s.requests.filter((r) => r.subject === sub), () => true)) got.set(a.req.requestId, a);
      ready = true;
      show();
    }
    return list(null);
  }, [readFull, followed]);

  const load = useCallback(async (): Promise<Activity[] | null> => {
    setLoading(true);
    window.clearTimeout(retry.current);
    try {
      if (!scan.current) {
        dropOldFileCache();
        const stored = fromStored(await kvGet("scan", SCAN_KEY));
        if (stored) {
          scan.current = stored;
          setCached(true);
          // Shown at once; the scan for newer blocks never waits for a request's metadata.
          void build().catch(() => undefined);
        }
      }
      const next = await loadTaggedRequests(scan.current, { onRetry: () => setRetrying(true) });
      scan.current = next;
      await kvSet("scan", SCAN_KEY, toStored(next));
      const out = await build();
      setError(null);
      setCached(false);
      return out;
    } catch (e) {
      setError(e instanceof Error ? e.message : "The chain could not be read");
      // Never an empty page: with nothing read yet, "Still reading the chain" stays up and the scan tries again.
      if (!scan.current) retry.current = window.setTimeout(() => void load(), 20_000);
      return null;
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, [build]);

  useEffect(() => {
    void load();
    return () => window.clearTimeout(retry.current);
  }, [load]);

  // Opening a subject reads its result files; going back home keeps what was read.
  useEffect(() => {
    void build();
  }, [subject, build]);

  // Follow open requests: poll every 30 seconds while anything is pending.
  useEffect(() => {
    window.clearTimeout(timer.current);
    const pending = (items ?? []).some((a) => a.state === "pending") || sentTxs().some((t) => Date.now() - t.at < 3_600_000);
    if (pending) timer.current = window.setTimeout(() => void load(), 30_000);
    return () => window.clearTimeout(timer.current);
  }, [items, load]);

  const readSubject = useCallback(
    async (id: string) => {
      const s = scan.current;
      if (!s) return [];
      const research = (r: TaggedRequest) => resultNameOf(r) !== null || r.action.startsWith("oracle.");
      const out = readable(await readFull(s, s.requests.filter((r) => r.subject === id), research));
      // A job a full read did not count leaves the light list too (Home, its totals and digests, Profile).
      const v = verdicts.current;
      setItems((prev) => (prev && prev.some((a) => v.get(a.req.requestId) === false && !a.notRead && a.state === "completed") ? prev.map((a) => (v.get(a.req.requestId) === false && !a.notRead && a.state === "completed" ? { ...a, notRead: reasons.current.get(a.req.requestId) ?? NOT_READ } : a)) : prev));
      return out;
    },
    [readFull],
  );

  const filling = useMemo(() => (items ?? []).some((a) => a.metaPending), [items]);
  return { items, error, loading, retrying, cached, filling, reload: load, readSubject };
}
