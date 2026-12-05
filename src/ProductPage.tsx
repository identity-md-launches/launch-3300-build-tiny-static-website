import { appFacts, builtOnLinkNames, factsSourceOfPage, pageLine, shownSlots, upToThree, usableUrlOf, type AppFacts } from "./facts";
import { cardOf } from "./model";
/**
 * Revision 39: the project page reads like a product page. The top says what the app is and what to know before using
 * it, in plain words; the addresses and the evidence sit under "Under the hood", one click away. Every block is left
 * out when the page has no data for it, so a page built before these keys still shows cleanly.
 */
import { AddPicturesButton, HowToUseBlock } from "./Pictures";
import { dependsOnLabel } from "./research";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { fetchShot } from "./api";
import { Connections } from "./Explorer";
import { ANSWER_KEYS, connectionRows, contractId, isNotChecked, LINK_WORDS, ownIds, pageOfId, usedByLinks, type GraphPage } from "./graph";
import { AddrText } from "./AddrText";
import { entryLiveness, statusOfContract, tokenLabel, tokensOfRow, type KeyRow, type TokenItem } from "./keyfacts";
import type { Liveness } from "./liveness";
import { paragraphsOf } from "./page";
import { SubjectLogo } from "./Logo";
import type { RecordModel } from "./model";
import { Gallery, listedShots, CategoryChip, MarkedText, ExplainedMark, chainNameOf, AskTheContract } from "./Overview";
import type { ExplainedKind, Line, Page } from "./page";
import { ACTIVITY_FAILED, ACTIVITY_MAX_REQUESTS, addressesIn, agoText, fillText, goodFromChecklist, scanActivity, shortAddress, shortAnswer, txUrl, type ActivityRow, type GoodToKnow, type Tone } from "./product";
import { CopyIcon, tokenChains, useKeyFacts } from "./Record";
import { subjectHref, to } from "./route";
import { SaveStar, toggleSaved, useSaved } from "./saved";
import { countLines } from "./settle";
import { chainIdOf } from "./subject";
import { startCheck, useSuggest } from "./Suggest";
import type { Activity } from "./useActivity";
import { ensNames } from "./ensBudget";

/* ---------- small shared pieces ---------- */

/** An address: monospace 13px, shortened as 0x1234…abcd, with a copy button. */
export function AddrCell({ address }: { address: string }) {
  return (
    <span className="addr-cell">
      <code className="mono-addr" title={address}>{shortAddress(address)}</code>
      <CopyIcon value={address} />
    </span>
  );
}

/** A status as a small mark; its words are its tooltip and its accessible name, never text beside the value. */
export function StatusMark({ words, tone = "quiet", focusable = true }: { words: string; tone?: "quiet" | "warn"; focusable?: boolean }) {
  // Inside a button (focusable false) the mark is not a second tab stop: its words join the button's name.
  return (
    <span className={`status-mark status-${tone}`} tabIndex={focusable ? 0 : undefined} role="img" aria-label={words} data-tip={words} title={words}>
      <span aria-hidden="true" className="status-dot" />
    </span>
  );
}

/** The weakest kind among a set of lines: proof, statement, claim. Undefined when there are none. */
export function weakestKind(lines: (Line | undefined)[]): ExplainedKind | undefined {
  const ks = lines.filter((l): l is Line => !!l).map((l) => l.kind as string);
  if (!ks.length) return undefined;
  if (ks.includes("claim")) return "claim";
  if (ks.includes("statement")) return "statement";
  return ks.every((k) => k === "proof") ? "proof" : "claim";
}

const linesOf = (m: Pick<RecordModel, "resolve">, ids: string[]) => ids.map((id) => m.resolve(id)).filter((l): l is Line => !!l);

/* ---------- 8. Header ---------- */

export function ProductHeader({ m, name, latest, logo }: { m: RecordModel; name: string; latest: Activity | undefined; logo?: string | null }) {
  const page = m.page;
  const chains = [...new Set((page?.contracts ?? []).filter((c) => c.status !== "test" && c.status !== "past").map((c) => chainIdOf(c.chain)).filter((x): x is number => !!x && !chainNameOf(x).startsWith("chain ")))].slice(0, 3);
  return (
    <header className="pp-head">
      {/* logo: the picture's logo from the one function the card and the Table row use (src/facts.ts). */}
      <SubjectLogo name={name} logo={logo !== undefined ? logo : latest?.logo} size={64} />
      <div className="pp-head-text">
        <h1 id="record-title" tabIndex={-1}>{name}</h1>
        <p className="pp-one"><AddrText text={pageLine(m.subject.id, page?.oneLine)} /></p>
        {(page?.category || chains.length > 0) && (
          <p className="chips">
            <CategoryChip category={page?.category} />
            {chains.map((c) => (
              <span key={c} className="chip">{chainNameOf(c)}</span>
            ))}
          </p>
        )}
      </div>
    </header>
  );
}

/* ---------- 9. Screenshots ---------- */

/**
 * The screenshot row. onUsable reports whether any listed screenshot is usable: false once every listed slot failed
 * its check, size or decoding (or none is listed), so the side column can offer Add pictures for a failed capture too.
 */
export function ShotRow({ m, latest, name, onUsable }: { m: RecordModel; latest: Activity | undefined; name: string; onUsable?: (usable: boolean) => void }) {
  // Every listed slot is read, so a usable screenshot listed fourth still shows (clean-up pass, item 2).
  const listed = listedShots(m.page, latest);
  const [urls, setUrls] = useState<Map<number, string | null>>(new Map());
  const [open, setOpen] = useState<number | null>(null);
  const dlg = useRef<HTMLDialogElement>(null);
  const key = latest ? `${latest.req.requestId}:${listed.map((s) => s.slot).join(",")}` : "";
  useEffect(() => {
    if (!latest?.completion || !listed.length) return;
    let live = true;
    const jobId = latest.via?.jobId ?? latest.jobId ?? null;
    for (const s of listed)
      fetchShot(latest.req, latest.completion, jobId, s.slot).then(
        (r) => live && setUrls((u) => new Map(u).set(s.slot, usableUrlOf({ slot: s.slot, ...r }))),
        () => live && setUrls((u) => new Map(u).set(s.slot, null)),
      );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (open !== null && !d.open) d.showModal?.();
    if (open === null && d.open) d.close();
  }, [open]);
  // The usable ones in the page's order, at most three; a slot still being read keeps its place.
  const shown = shownSlots(listed, urls);
  const usable = shown.length > 0;
  useEffect(() => {
    onUsable?.(usable);
  }, [usable, onUsable]);
  if (!shown.length) return null;
  return (
    <section className="pp-shots" aria-label="Screenshots">
      <ul className="shot-row">
        {shown.map((s, i) => {
          const u = urls.get(s.slot);
          return (
            <li key={s.slot}>
              <button type="button" className="shot-btn" onClick={() => setOpen(s.slot)} aria-label={`Open screenshot ${i + 1}${s.caption ? `: ${s.caption}` : ""}`}>
                {u ? <img src={u} alt="" width={320} height={200} loading="lazy" /> : <span className="shot-wait" aria-hidden="true" />}
              </button>
            </li>
          );
        })}
      </ul>
      <dialog ref={dlg} className="shot-dialog" aria-label={`Screenshots of ${name}`} onClose={() => setOpen(null)} onClick={(e) => e.target === dlg.current && setOpen(null)}>
        {open !== null && (
          <>
            <div className="shot-dialog-bar">
              <button type="button" className="btn" onClick={() => setOpen(null)} autoFocus>
                Close
              </button>
            </div>
            <Gallery m={m} latest={latest} name={name} start={open} />
          </>
        )}
      </dialog>
    </section>
  );
}

/* ---------- 10. In plain words ---------- */

const PLAIN_TITLES: Record<(typeof ANSWER_KEYS)[number], string> = { what_it_does: "What you do there", who_controls_it: "Who is in charge", built_on: "What it stands on" };
const PLAIN_ICONS: Record<(typeof ANSWER_KEYS)[number], ReactNode> = {
  what_it_does: <path d="M4 10h12M10 4l6 6-6 6" />,
  who_controls_it: <path d="M10 3l6 3v4c0 4-2.7 6.4-6 7-3.3-.6-6-3-6-7V6z" />,
  built_on: <path d="M3 14h14M5 10h10M7 6h6" />,
};

export function PlainWords({ page, openLines }: { page: Page; openLines: (ids: string[]) => void }) {
  const a = page.answers;
  if (!a) return null;
  return (
    <section className="pp-sec" aria-labelledby="plain-title">
      <h2 id="plain-title">In plain words</h2>
      <ul className="plain-rows">
        {ANSWER_KEYS.map((k) => {
          const ans = a[k];
          // depends_on: a second sentence in Who is in charge (revision 47), shown whenever the page has one, also when
          // who controls the app itself is not checked yet: what it depends on is known on its own.
          const dep = k === "who_controls_it" ? page.dependsOn?.[0] : undefined;
          const text = (ans?.text ?? "Not checked yet.") + (dep ? ` ${dep.text || `It depends on ${dependsOnLabel(dep, page.things ?? [])}.`}` : "");
          const lines = [...(ans?.lines ?? []), ...(dep?.lines ?? []).filter((l) => !(ans?.lines ?? []).includes(l))];
          const body = (
            <>
              <span className="icon-tile" aria-hidden="true">
                <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  {PLAIN_ICONS[k]}
                </svg>
              </span>
              <span className="plain-text">
                <span className="plain-q">{PLAIN_TITLES[k]}</span>
                <span className={`plain-a${isNotChecked(text) ? " muted" : ""}`}><AddrText text={text} /></span>
              </span>
            </>
          );
          return (
            <li key={k}>
              {lines.length ? (
                <button type="button" className="plain-row is-open" onClick={() => openLines(lines)} title={`Open the ${lines.length === 1 ? "line" : `${lines.length} lines`} it rests on`}>
                  {body}
                </button>
              ) : (
                <div className="plain-row">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
      {page.howToUse && <HowToUseBlock how={page.howToUse} openLines={openLines} />}
    </section>
  );
}

/* ---------- 11. Good to know ---------- */

const TONE_WORDS: Record<Tone, string> = { good: "Protects you", care: "Could surprise you", open: "Nobody has checked this yet" };

export function ToneIcon({ tone }: { tone: Tone }) {
  return (
    <span className={`tone-icon tone-${tone}`} role="img" aria-label={TONE_WORDS[tone]} title={TONE_WORDS[tone]}>
      <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {tone === "good" ? <path d="M5 10.5l3.2 3L15 7" /> : tone === "care" ? <path d="M10 5v6M10 14.5v.5" /> : <path d="M7.5 7.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.5v.4M10 14.5v.5" />}
      </svg>
    </span>
  );
}

/** The rows shown: the page's good_to_know, else rows built from its checklist. Pure, for tests. */
export const goodRowsOf = (page: Page): GoodToKnow[] => (page.goodToKnow?.length ? page.goodToKnow : goodFromChecklist(page.checklist));

/** One neutral grey mark for checklist rows that do not protect the user. */
function NeutralIcon() {
  return (
    <span className="tone-icon tone-neutral" aria-hidden="true">
      <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M10 9v5M10 6v.5" />
      </svg>
    </span>
  );
}

export function GoodToKnowSection({ m, page, openLines }: { m: RecordModel; page: Page; openLines: (ids: string[]) => void }) {
  const s = useSuggest();
  const rows = goodRowsOf(page);
  const fromChecklist = !page.goodToKnow?.length;
  if (!rows.length) return null;
  return (
    <section className="pp-sec" aria-labelledby="good-title">
      <h2 id="good-title">Good to know</h2>
      <ul className="good-rows">
        {rows.map((r, i) => {
          const refs = linesOf(m, r.lines);
          return (
            <li key={i} className={`good-row tone-row-${r.tone}${fromChecklist && r.q ? " good-q-row" : ""}`}>
              {fromChecklist && r.tone !== "good" ? <NeutralIcon /> : <ToneIcon tone={r.tone} />}
              {fromChecklist && r.q ? (
                <div className="good-qa">
                  <h3 className="good-q">{r.q}</h3>
                  <p className="good-text">
                    <MarkedText text={r.a ?? r.text} kind={r.tone === "open" ? undefined : weakestKind(refs)} />
                  </p>
                </div>
              ) : (
                <p className="good-text">
                  <MarkedText text={r.text} kind={r.tone === "open" ? undefined : weakestKind(refs)} />
                </p>
              )}
              <div className="good-act">
                {r.tone === "open" ? (
                  <button type="button" className="btn btn-small" onClick={() => startCheck(s, r.text, subjectHref(m.subject.id, "suggest-changes"))}>
                    Ask the swarm to check
                  </button>
                ) : refs.length ? (
                  <button type="button" className="btn btn-small" onClick={() => openLines(refs.map((l) => l.id))}>
                    See why
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ---------- 11a. Latest activity ---------- */

type ActState = { st: "reading" } | { st: "error"; why: string } | { st: "done"; rows: ActivityRow[]; names: Map<string, string>; reachedStart: boolean; error: string | null; failed: { chainId: number; error: string | null }[]; unread: number[] };

export function LatestActivity({ page }: { page: Page }) {
  const entries = page.activity ?? [];
  const [state, setState] = useState<ActState>({ st: "reading" });
  const [round, setRound] = useState(0);
  const key = entries.map((e) => `${e.contract}:${e.event}`).join("|");
  useEffect(() => {
    if (!entries.length) return;
    let live = true;
    setState({ st: "reading" });
    (async () => {
      const main = page.contracts.find((c) => c.main && c.status !== "test" && c.status !== "past");
      const r = await scanActivity(entries, page.startBlock ?? null, undefined, main ? chainIdOf(main.chain) : null);
      const rows = r.rows;
      // ENS names use what is left of the 20 requests, every POST counted (src/ensBudget.ts): never more than 20 in all.
      const names = await ensNames(addressesIn(rows), { left: Math.max(0, ACTIVITY_MAX_REQUESTS - r.requests), sent: 0 });
      if (r.error) console.warn("Latest activity, some blocks not read:", r.error);
      if (live) setState({ st: "done", rows, names, reachedStart: r.reachedStart, error: r.error, failed: r.chains.filter((c) => c.error && !c.unread), unread: r.chains.filter((c) => c.unread).map((c) => c.chainId) });
    })().catch((e: unknown) => {
      console.warn("Latest activity could not be read:", e instanceof Error ? e.message : e);
      if (live) setState({ st: "error", why: e instanceof Error ? e.message : String(e) });
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, round]);
  if (!entries.length) return null;
  return (
    <section className="pp-sec" aria-labelledby="act-title">
      <h2 id="act-title">Latest activity</h2>
      <div aria-live="polite">
        {state.st === "reading" ? (
          <p className="quiet">Reading the newest uses from the chain…</p>
        ) : state.st === "error" ? (
          <p className="error">
            {/* Every public node failed: a plain line, never the raw error (it goes to the console). */}
            {ACTIVITY_FAILED}{" "}
            <button type="button" className="btn btn-small" onClick={() => setRound((n) => n + 1)}>
              Try again
            </button>
          </p>
        ) : !state.rows.length ? (
          <p className="quiet">No use found in the newest blocks read{state.reachedStart ? ", back to the block the contract was deployed in" : ""}{state.failed.length ? `; not read: ${state.failed.map((c) => chainNameOf(c.chainId)).join(", ")}` : ""}.</p>
        ) : (
          <ul className="act-rows">
            {state.rows.map((r) => {
              const u = txUrl(r.chainId, r.tx);
              return (
                <li key={r.key} className="act-row">
                  <span className="act-text"><AddrText text={fillText(r.entry.text, r.args, state.names, true)} /></span>
                  <span className="act-meta">
                    {r.time ? agoText(r.time) : `${chainNameOf(r.chainId)}, block ${r.block.toLocaleString("en-US")}`}
                    {u && (
                      <>
                        {" · "}
                        <a href={u} target="_blank" rel="noopener noreferrer">
                          Transaction<span className="sr-only"> (opens in a new tab)</span>
                        </a>
                      </>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {state.st === "done" && state.unread.length > 0 && (
          <p className="quiet act-unread">
            Not read within the 20 requests: {state.unread.map(chainNameOf).join(", ")}.{" "}
            <button type="button" className="btn btn-small" onClick={() => setRound((n) => n + 1)}>
              Try again
            </button>
          </p>
        )}
        {state.st === "done" && state.rows.length > 0 && state.error && (
          // The chain's name and Try again only: the node's own error goes to the console.
          <p className="error">
            Some of the newest blocks could not be read{state.failed.length ? ` on ${state.failed.map((c) => chainNameOf(c.chainId)).join(", ")}` : ""}.{" "}
            <button type="button" className="btn btn-small" onClick={() => setRound((n) => n + 1)}>
              Try again
            </button>
          </p>
        )}
      </div>
      <p className="quiet small">Read live from a public node by your browser. No wallet needed.</p>
    </section>
  );
}

/* ---------- 12. Under the hood ---------- */

function Fold({ title, summary, children }: { title: string; summary?: string; children: ReactNode }) {
  return (
    <details className="fold">
      <summary className="fold-row">
        <span className="fold-title">{title}</span>
        {summary && <span className="fold-sum">{summary}</span>}
        <span className="fold-chev" aria-hidden="true" />
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}

export interface ContractRow {
  address: string;
  chain: string;
  name: string;
  what: string;
  who: string;
  status: string;
}
/** Contracts: name and what from things, who can change it from explained, else from links. Pure, for tests. */
export function contractRows(page: Page): ContractRow[] {
  const things = new Map((page.things ?? []).map((t) => [t.id, t] as const));
  return page.contracts.map((c) => {
    const id = contractId(c.address, chainIdOf(c.chain)) ?? "";
    const t = things.get(id);
    const x = page.explained?.contracts.find((e) => e.address.toLowerCase() === c.address.toLowerCase());
    const whoX = x?.sentences.find((s) => s.part === "who_can_change")?.text;
    const whoL = (page.links ?? []).filter((l) => l.to === id && (l.type === "can_change" || l.type === "owned_by")).map((l) => things.get(l.from)?.name ?? shortAddress(l.from.split(":").pop() ?? l.from));
    return {
      address: c.address,
      chain: c.chain,
      name: t?.name || c.role || "Contract",
      what: t?.what || x?.sentences.find((s) => !s.part)?.text || c.role || "",
      who: whoX || (whoL.length ? whoL.join(", ") : "Not checked yet."),
      status: c.status,
    };
  });
}

export interface TokenRow {
  name: string;
  what: string;
  /** Every address it is listed at, the home chain first, each with its chain ("" when not written). */
  chains: { address: string; chain: string; note: string }[];
  status: Liveness;
  more: string;
}
/** The Tokens row of Key facts (useKeyFacts, so patches apply), or of the raw infobox when Key facts has none. */
const TOKENS_LABEL = /^tokens?$/i;
/**
 * Tokens from the Key facts token parser (tokensOfRow): a values list, a legacy text split at its semicolons, or one
 * token on several chains. Each keeps its other chains' addresses and its live, test or past status. "Can more be
 * created?" comes from the token's explained sentences, else the checklist's minting question when there is one token.
 */
export function tokenRows(page: Page, kfRow?: KeyRow): TokenRow[] {
  const raw = page.infobox.find((r) => TOKENS_LABEL.test(r.label.trim()));
  const parsed: TokenItem[] = kfRow?.tokens.length ? kfRow.tokens : kfRow && !raw ? [] : raw ? tokensOfRow(kfRow && kfRow.value !== raw.value ? { value: kfRow.value, url: kfRow.url } : raw) : [];
  const of = statusOfContract(page.contracts);
  const check = page.checklist?.[1];
  const label = kfRow?.label ?? raw?.label ?? "Tokens";
  const mintOf = (texts: string[]) => texts.find((x) => /\b(mint|created?|cap|fixed|new tokens|supply)\b/i.test(x));
  // A page whose tokens are only in explained.tokens (no Tokens fact) still lists them, without an address.
  if (!parsed.length)
    return (page.explained?.tokens ?? [])
      .filter((x) => x.token.trim())
      .map((x) => {
        const texts = x.sentences.map((y) => y.text);
        const mint = mintOf(texts);
        return { name: x.token.trim(), what: texts.find((t) => t !== mint) ?? "", chains: [], status: "live" as Liveness, more: mint ?? "Not checked yet." };
      });
  return parsed
    .filter((t) => tokenLabel(t))
    .map((t, i) => {
      const name = tokenLabel(t);
      const ex = page.explained?.tokens.find((x) => x.token.toLowerCase() === name.toLowerCase());
      const mint = ex?.sentences.find((x) => /\b(mint|created?|cap|fixed|new tokens|supply)\b/i.test(x.text))?.text;
      const status = entryLiveness(label, { status: t.status, name: t.symbol, text: t.purpose, chain: t.chain, address: t.address }, of);
      const what = (t.symbol ? t.purpose : "") || (page.things ?? []).find((x) => x.kind === "token" && x.name.toLowerCase() === name.toLowerCase())?.what || "";
      return { name, what, chains: tokenChains(t, t.chain).map((c) => ({ address: c.address, chain: c.chain, note: c.note })), status, more: mint || (parsed.length === 1 && i === 0 && check && !isNotChecked(check.a) ? check.a : "Not checked yet.") };
    });
}

const plural = (n: number, w: string) => `${n.toLocaleString("en-US")} ${w}${n === 1 ? "" : "s"}`;
/** The first sentence of a text, at most 90 characters, for a closed fold's header. */
export function excerpt(text: string): string {
  const t = text.trim().replace(/\s+/g, " ");
  const first = /^(.+?[.!?])(?:\s|$)/.exec(t)?.[1] ?? t;
  return first.length > 90 ? `${first.slice(0, 89).replace(/\s+\S*$/, "")}…` : first;
}

export function UnderTheHood({ m, page, me, graph, openLines, moreFacts, summary, steps: stepsNode }: { m: RecordModel; page: Page; me: GraphPage | null; graph: GraphPage[]; openLines: (ids: string[]) => void; moreFacts: ReactNode; summary: ReactNode; steps: ReactNode }) {
  const kf = useKeyFacts(m);
  const contracts = contractRows(page);
  const tokens = tokenRows(page, kf.rows.find((r) => TOKENS_LABEL.test(r.label.trim())));
  const steps = page.explained?.howItWorks ?? [];
  const all = m.sections.flatMap((x) => x.rows.map((r) => r.line));
  const c = countLines(all);
  // Connections: the same outgoing rows and incoming pages the Connections component lists.
  const outRows = me ? connectionRows(me, graph).filter((r) => r.entries.length) : [];
  const outCount = outRows.reduce((n, r) => n + r.entries.length, 0);
  const usedBy = me ? usedByLinks(me.id, graph) : [];
  const connSummary = [outCount ? plural(outCount, "link") : "", usedBy.length ? `used by ${plural(usedBy.length, "page")}` : ""].filter(Boolean).join(", ");
  const firstText = paragraphsOf(m.summary)[0]?.map((x) => x.text).join(" ") ?? "";
  const showHow = steps.length > 0 || !!firstText;
  const showRecord = all.length > 0 || m.sourceList.length > 0;
  const showAsk = (page.ask?.length ?? 0) > 0;
  if (!contracts.length && !tokens.length && !connSummary && !showHow && !moreFacts && !showAsk && !showRecord) return null;
  return (
    <section className="pp-sec" aria-labelledby="hood-title">
      <h2 id="hood-title">Under the hood</h2>
      <div className="folds">
        {contracts.length > 0 && (
          <Fold title={`Contracts (${contracts.length})`} summary={contracts.slice(0, 2).map((r) => r.name).join(", ") + (contracts.length > 2 ? "…" : "")}>
            <div className="table-box">
              <table className="tbl">
                <thead>
                  <tr>
                    <th scope="col">Contract</th>
                    <th scope="col">Address</th>
                    <th scope="col">What it is</th>
                    <th scope="col">Who can change it</th>
                  </tr>
                </thead>
                <tbody>
                  {contracts.map((r) => (
                    <tr key={`${r.chain}:${r.address}`}>
                      <td>
                        {r.name}
                        {(r.status === "test" || r.status === "past") && <StatusMark words={r.status === "test" ? "Test network" : "Past: no longer in use"} />}
                      </td>
                      <td>
                        <AddrCell address={r.address} />
                        {r.chain && <span className="quiet small cell-sub">{r.chain}</span>}
                      </td>
                      <td><AddrText text={r.what} /></td>
                      <td className={isNotChecked(r.who) ? "quiet" : ""}><AddrText text={r.who} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Fold>
        )}
        {tokens.length > 0 && (
          <Fold title={`Tokens (${tokens.length})`} summary={tokens.slice(0, 3).map((t) => t.name).join(", ") + (tokens.length > 3 ? "…" : "")}>
            <div className="table-box">
              <table className="tbl">
                <thead>
                  <tr>
                    <th scope="col">Token</th>
                    <th scope="col">Address</th>
                    <th scope="col">What it is for</th>
                    <th scope="col">Can more be created?</th>
                  </tr>
                </thead>
                <tbody>
                  {tokens.map((t, i) => (
                    <tr key={`${i}:${t.name}`}>
                      <td>
                        {t.name}
                        {(t.status === "test" || t.status === "past") && <StatusMark words={t.status === "test" ? "Test network" : "Past: no longer in use"} />}
                      </td>
                      <td>
                        {t.chains.length ? (
                          <ul className="addr-list">
                            {t.chains.map((a) => (
                              <li key={`${a.address}@${a.chain}`}>
                                <AddrCell address={a.address} />
                                {(a.chain || a.note) && <span className="quiet small cell-sub">{[a.chain, a.note].filter(Boolean).join(", ")}</span>}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="quiet">Not listed</span>
                        )}
                      </td>
                      <td><AddrText text={t.what} /></td>
                      <td className={isNotChecked(t.more) ? "quiet" : ""}><AddrText text={t.more} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Fold>
        )}
        {me && connSummary && (
          <Fold title="Connections" summary={connSummary}>
            <Connections me={me} pages={graph} openLines={openLines} />
          </Fold>
        )}
        {showHow && (
          <Fold title="How it works" summary={steps.length ? plural(steps.length, "step") : excerpt(firstText)}>
            {summary}
            {stepsNode}
          </Fold>
        )}
        {moreFacts && (
          <Fold title="More facts" summary="Website, accounts, people and figures">
            {moreFacts}
          </Fold>
        )}
        {showAsk && (
          <Fold title="Ask the contract" summary={`${page.ask!.length} question${page.ask!.length === 1 ? "" : "s"}, answered live`}>
            <AskTheContract m={m} />
          </Fold>
        )}
        {showRecord && (
          <Fold title="The full record" summary={[plural(all.length, "line"), m.sourceList.length ? plural(m.sourceList.length, "source") : ""].filter(Boolean).join(", ")}>
            <p>
              {all.length.toLocaleString("en-US")} lines: {c.proven.toLocaleString("en-US")} proven, {c.stated.toLocaleString("en-US")} stated, {c.claimed.toLocaleString("en-US")} claimed.{" "}
              {m.sourceList.length > 0 && `${m.sourceList.length.toLocaleString("en-US")} sources. `}
              <a href={to("record")}>Open the Record tab</a>
            </p>
          </Fold>
        )}
      </div>
    </section>
  );
}

/* ---------- 13. Side column ---------- */

/** Built on, for the side column (src/facts.ts builtOnLinkNames; kept here for older callers). */
export const builtOnNames = builtOnLinkNames;
/** Its tokens: only things tied to the subject with token_of; a token it is paid in is not its token. Pure. */
export function ownTokenNames(me: Pick<GraphPage, "id" | "links" | "contracts" | "things">): string[] {
  const own = new Set([graphSelf(me.id), ...me.contracts]);
  const paid = new Set(me.links.filter((l) => l.type === "paid_in").map((l) => l.to));
  const out: string[] = [];
  for (const l of me.links) {
    if (l.type !== "token_of") continue;
    const tok = own.has(l.to) ? l.from : own.has(l.from) ? l.to : null;
    if (!tok || paid.has(tok)) continue;
    const name = me.things.find((t) => t.id === tok)?.name || shortAddress(tok.split(":").pop() ?? tok);
    if (!out.includes(name)) out.push(name);
  }
  return out;
}
const graphSelf = (id: string) => [...ownIds({ id, links: [], contracts: [] })][0]!;
export { upToThree };

export function SideColumn({ m, page, name, me, graph, noPictures = false, facts }: { m: RecordModel; page: Page; name: string; me: GraphPage | null; graph: GraphPage[]; noPictures?: boolean; facts?: AppFacts }) {
  const saved = useSaved().includes(m.subject.id);
  const all = m.sections.flatMap((x) => x.rows.map((r) => r.line));
  const proofs = all.filter((l) => l.kind === "proof").length;
  const users = me ? usedByLinks(me.id, graph).map((u) => u.page) : [];
  const who = page.answers?.who_controls_it;
  // In charge and Built on from the one function the Home card and the Table row use (src/facts.ts).
  const f = facts ?? appFacts(factsSourceOfPage(m.subject.id, page, cardOf(page, undefined), null), graph);
  const charge = f.inCharge;
  const built = f.builtOn;
  const tokens = me ? ownTokenNames(me) : [];
  const rows: { k: string; v: ReactNode; quiet?: boolean; tip?: string }[] = [
    {
      k: "In charge",
      v: (
        <>
          {charge ? <AddrText text={charge} /> : "Not checked yet"}
          {page.dependsOn?.length ? <span className="side-sub">Depends on: {page.dependsOn.slice(0, 3).map((d) => dependsOnLabel(d, page.things ?? [])).join(", ")}{page.dependsOn.length > 3 ? ` +${page.dependsOn.length - 3}` : ""}</span> : null}
        </>
      ),
      quiet: !charge,
      ...(charge && who && charge !== who.text ? { tip: who.text } : {}),
    },
    { k: "Built on", v: built.length ? f.builtOnText : "Not checked yet", quiet: !built.length },
    ...(tokens.length ? [{ k: "Its tokens", v: upToThree(tokens) }] : []),
    {
      k: "Used by",
      v: users.length ? (
        <>
          {users.slice(0, 3).map((u, i) => (
            <span key={u.id}>
              {i ? ", " : ""}
              <a href={subjectHref(u.id)}>{u.name}</a>
            </span>
          ))}
          {users.length > 3 ? ` +${users.length - 3}` : ""}
        </>
      ) : (
        "No page here yet"
      ),
      quiet: !users.length,
    },
    { k: "Checked", v: `${plural(all.length, "line")}, ${proofs.toLocaleString("en-US")} ${proofs === 1 ? "proof" : "proofs"}` },
  ];
  return (
    <aside className="pp-side" aria-label={`${name} at a glance`}>
      <div className="side-card">
        <div className="side-actions">
          {page.app && (
            <a className="btn btn-primary btn-wide pp-open-side" href={page.app.url} target="_blank" rel="noopener noreferrer">
              Open the app
              <span className="sr-only"> ({page.app.label}, opens in a new tab)</span>
            </a>
          )}
          <button type="button" className="btn btn-wide" aria-pressed={saved} onClick={() => toggleSaved(m.subject.id)}>
            {saved ? "Saved" : "Save"}
          </button>
        </div>
        {f.needsRebuild && (
          <p className="chips">
            <span className="chip chip-quiet chip-rebuild">Needs a rebuild</span>
          </p>
        )}
        <dl className="side-rows">
          {rows.map((r) => (
            <div key={r.k} className="side-row">
              <dt>{r.k}</dt>
              <dd className={r.quiet ? "quiet" : ""} title={r.tip}>{r.v}</dd>
            </div>
          ))}
        </dl>
        <div className="side-links">
          {me && (
            <a className="btn btn-wide" href={`#/map?focus=${encodeURIComponent(me.id)}`}>
              See it on the map
            </a>
          )}
          {noPictures && <AddPicturesButton subject={m.subject.id} />}
          <a className="btn btn-wide" href={to("suggest-changes")}>
            Add or fix something
          </a>
        </div>
      </div>
    </aside>
  );
}

export { SaveStar, LINK_WORDS, ExplainedMark };
