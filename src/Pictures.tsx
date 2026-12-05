/** Revision 47 views: How to use it, history, the Add pictures button and the tray's pictures offer. */
import { createContext, useContext, useEffect, useState } from "react";
import { AddrText } from "./AddrText";
import type { Page } from "./page";
import { askPictures, historyDate, newestPictures, type HistoryEntry, type HowToUse } from "./research";
import { isDeepGoal, sentTxs, type Activity } from "./useActivity";

/** The live price of a single job (the pictures job's own action), read once in App. */
export const PicturesPrice = createContext("Reading price…");

/** "Add pictures · 0.5 IMD": opens the pictures pay dialog for the subject. */
export function AddPicturesButton({ subject, className = "btn btn-wide" }: { subject: string; className?: string }) {
  const price = useContext(PicturesPrice);
  return (
    <button type="button" className={className} onClick={() => askPictures(subject)}>
      Add pictures · {price}
    </button>
  );
}

/** "How to use it": a short numbered block under In plain words, with what a person needs and what it costs. */
export function HowToUseBlock({ how, openLines }: { how: HowToUse; openLines: (ids: string[]) => void }) {
  const cite = (lines: string[]) =>
    lines.length ? (
      <button type="button" className="cite-btn" onClick={() => openLines(lines)} aria-label={`Open the ${lines.length === 1 ? "line" : `${lines.length} lines`} it rests on`}>
        {lines.length === 1 ? "1 line" : `${lines.length} lines`}
      </button>
    ) : null;
  return (
    <div className="how-use" aria-labelledby="how-use-title">
      <h3 id="how-use-title">How to use it</h3>
      {how.needs.length > 0 && (
        <p className="how-use-needs">
          <span className="how-use-k">You need</span> {how.needs.map((n, i) => (
            <span key={i}>
              {i ? "; " : ""}
              <AddrText text={n.text} /> {cite(n.lines)}
            </span>
          ))}
        </p>
      )}
      {how.steps.length > 0 && (
        <ol className="how-use-steps">
          {how.steps.map((s, i) => (
            <li key={i}>
              <AddrText text={s.text} /> {cite(s.lines)}
            </li>
          ))}
        </ol>
      )}
      {how.costs.length > 0 && (
        <p className="how-use-costs">
          <span className="how-use-k">What it costs</span> {how.costs.map((c, i) => (
            <span key={i}>
              {i ? "; " : ""}
              <AddrText text={c.text} /> {cite(c.lines)}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

/** History inside More facts: dated entries, newest first. */
export function HistoryList({ history }: { history: HistoryEntry[] }) {
  return (
    <div className="history-box">
      <h3>History</h3>
      <ol className="history-list">
        {history.map((h, i) => (
          <li key={i}>
            <time dateTime={h.date}>{historyDate(h.date)}</time>
            <span><AddrText text={h.text} /></span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Whether a page has a picture to show: the newest pictures job's, else the page's own listed screenshots. */
export const hasPictures = (page: Pick<Page, "screenshots"> | null, pics: Activity | undefined) => !!pics?.pictures?.screenshots.length || !!page?.screenshots?.length;

/**
 * The tray's offer: when a Deep page this browser paid for has landed and no pictures job came after it, "Add pictures".
 * Dismissed for the visit with Not now.
 */
export function PicturesOffer({ subject, items, page }: { subject: string; items: Activity[] | null; page: Page | null }) {
  const key = `pictures-offer:${subject}`;
  const [hidden, setHidden] = useState(() => {
    try {
      return sessionStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  const mine = new Set(sentTxs().map((t) => t.hash.toLowerCase()));
  const deep = (items ?? []).filter((a) => a.req.subject === subject && isDeepGoal(a.req) && a.state === "completed" && !!a.page && mine.has(a.req.transactionHash.toLowerCase())).at(-1);
  const pics = newestPictures(items, subject);
  const pending = (items ?? []).some((a) => a.req.subject === subject && a.req.kind === "pictures" && a.state === "pending");
  const on = !!deep && !hidden && !pending && (!pics || pics.req.blockNumber < deep.req.blockNumber) && !!page;
  useEffect(() => {
    document.body.classList.toggle("has-offer", on);
    return () => document.body.classList.remove("has-offer");
  }, [on]);
  if (!on) return null;
  return (
    <div className="tray tray-offer" role="region" aria-label="Add pictures">
      <div className="tray-in">
        <p className="tray-text">Your Deep page for {page.name || subject} is in. A Deep run brings back text only.</p>
        <div className="tray-actions">
          <AddPicturesButton subject={subject} className="btn btn-primary" />
          <button
            type="button"
            className="btn"
            onClick={() => {
              setHidden(true);
              try {
                sessionStorage.setItem(key, "1");
              } catch {
                /* private mode: hidden for this view only */
              }
            }}
          >
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}
