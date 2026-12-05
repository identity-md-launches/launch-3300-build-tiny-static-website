/**
 * Home's two views of the project list (revision 35): Cards (the default) and List, the category chips above both, and
 * the switch between them, remembered in this browser. A card shows the first screenshot cropped from the top at 16 by
 * 10 (or the logo on a light tile), logo and name, one_line, the category, a play button to the app and "Dive in".
 */
import { AddPicturesButton } from "./Pictures";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { CardRows } from "./Explorer";
import { fetchLogoByHash, fetchShot, registerPageMedia } from "./api";
import type { Digest } from "./model";
import { kvSet } from "./store";
import type { LogoEntry } from "./digest";
import { localDate } from "./dates";
import { SubjectLogo } from "./Logo";
import { initialOf } from "./lookup";
import { statusText, unreadableText, type SubjectSummary } from "./model";
import { CATEGORY_WORDS, CategoryChip } from "./Overview";
import { CATEGORIES, type Category } from "./page";
import { subjectHref } from "./route";
import { SaveStar } from "./saved";
import { isPageJob, type Activity } from "./useActivity";
import { ACTIONS } from "./config";

export type HomeView = "cards" | "list";
const VIEW_KEY = "swarmpedia.homeView";

/** The view this browser chose last; Cards when none was chosen or storage is closed. */
export function readView(): HomeView {
  try {
    return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "cards";
  } catch {
    return "cards";
  }
}
export function useHomeView(): [HomeView, (v: HomeView) => void] {
  const [v, setV] = useState<HomeView>(readView);
  const set = (x: HomeView) => {
    setV(x);
    try {
      localStorage.setItem(VIEW_KEY, x);
    } catch {
      /* private mode: the choice lasts for this visit */
    }
  };
  return [v, set];
}

export function ViewSwitch({ view, set }: { view: HomeView; set: (v: HomeView) => void }) {
  return (
    <div className="view-switch" role="group" aria-label="Show as">
      <button type="button" aria-pressed={view === "cards"} onClick={() => set("cards")}>
        Cards
      </button>
      <button type="button" aria-pressed={view === "list"} onClick={() => set("list")}>
        List
      </button>
      <a className="view-map" href="#/map">
        Map
      </a>
    </div>
  );
}

/** "All" and one chip per category with at least one project, each with its count, in the categories' own order. */
export function categoryCounts(rows: Pick<SubjectSummary, "category">[]): { category: Category; n: number }[] {
  return CATEGORIES.map((c) => ({ category: c, n: rows.filter((r) => r.category === c).length })).filter((x) => x.n > 0);
}

export function CategoryChips({ rows, value, set }: { rows: Pick<SubjectSummary, "category">[]; value: Category | null; set: (c: Category | null) => void }) {
  const cats = categoryCounts(rows);
  // With a category chosen, "All" always stays, so the filter can be cleared.
  if (!cats.length && value === null) return null;
  return (
    <div className="cat-chips" role="group" aria-label="Filter by category">
      <button type="button" className="chip" aria-pressed={value === null} onClick={() => set(null)}>
        All <span className="num">{rows.length.toLocaleString("en-US")}</span>
      </button>
      {cats.map(({ category, n }) => (
        <button key={category} type="button" className="chip" aria-pressed={value === category} onClick={() => set(value === category ? null : category)}>
          {CATEGORY_WORDS[category]} <span className="num">{n.toLocaleString("en-US")}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * The category a visitor chose, as long as the rows the search leaves still hold one in it; otherwise none, so the
 * search's matches show under All. Pure, for tests.
 */
export function liveCategory(rows: Pick<SubjectSummary, "category">[], cat: Category | null): Category | null {
  return cat && rows.some((r) => r.category === cat) ? cat : null;
}

/**
 * Logos Home has a hash for (from a stored or published digest) but not the image: each read once, checked against its
 * hash, and kept in the digests store under that hash, so the card, its tile and the List row show the project's logo
 * on a first visit. A file that fails a check is left out and the letter tile stays.
 */
export function useHashLogos(items: unknown[] | null, digests: Map<string, Digest> | undefined, logos: Map<string, string> | undefined): Map<string, string> {
  const [got, setGot] = useState<Map<string, string>>(new Map());
  const tried = useRef(new Set<string>());
  const want = items?.length && digests ? [...digests.values()].map((d) => d.hasPage && d.logoHash).filter((h): h is string => !!h && !logos?.has(h)) : [];
  const sig = [...new Set(want)].sort().join(",");
  useEffect(() => {
    // Every hash is read once per visit; its result is kept even if the list changes meanwhile.
    for (const h of sig ? sig.split(",") : []) {
      if (tried.current.has(h)) continue;
      tried.current.add(h);
      fetchLogoByHash(h).then(
        (url) => {
          void kvSet("digests", `logo:${h}`, { type: "logo", hash: h, url } satisfies LogoEntry);
          setGot((m) => new Map(m).set(h, url));
        },
        (e: unknown) => console.warn(`Logo ${h.slice(0, 12)} could not be read:`, e instanceof Error ? e.message : e),
      );
    }
  }, [sig]);
  return got;
}

/**
 * The card's screenshot: read from the page request's result (checked and cached by fetchShot) once the card shows.
 * Every usable slot is tried in order, so a card shows a screenshot whenever the page has one that reads.
 */
function useCardShot(s: SubjectSummary, items: Activity[] | null): string | null {
  const [url, setUrl] = useState<{ key: string; url: string | null }>({ key: "", url: null });
  const slots = s.shot ? (s.shot.slots?.length ? s.shot.slots : [s.shot.slot]) : [];
  const key = s.shot ? `${s.shot.req}:${slots.join(",")}` : "";
  const a = key ? items?.find((x) => x.req.requestId === s.shot!.req) : undefined;
  // The result is read through its job id: wait for it, and read again when it arrives (revision 43).
  const jobId = a?.via?.jobId ?? a?.jobId ?? null;
  const ready = !!a?.completion && !!jobId;
  useEffect(() => {
    if (!key || !a?.completion || !jobId) return;
    let live = true;
    if (s.shot?.files?.length) registerPageMedia(s.shot.req, { screenshots: s.shot.files });
    (async () => {
      for (const slot of slots) {
        try {
          const r = await fetchShot(a.req, a.completion!, jobId, slot);
          if (r.url) return r.url;
        } catch {
          /* the next slot */
        }
      }
      return null;
    })().then((u) => live && setUrl({ key, url: u }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready, jobId]);
  return url.key === key ? url.url : null;
}

/** The small outlined play button: opens the app in a new tab; the app's label is its tooltip and name. */
export function PlayButton({ app, name }: { app: SubjectSummary["app"]; name: string }) {
  if (!app) return null;
  return (
    <a className="play" href={app.url} target="_blank" rel="noopener noreferrer" title={app.label} aria-label={`${app.label}: ${name} (opens in a new tab)`}>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
        <path d="M5 3.5v9l7-4.5-7-4.5Z" fill="currentColor" />
      </svg>
    </a>
  );
}

/** One_line, or for a subject with no page the words Home shows for it. */
function lineOf(s: SubjectSummary): string {
  if (s.unread && !s.unreadable) return "Open its page to read the record.";
  if (s.hasPage) return s.oneLine || "No one-line description yet.";
  if (s.unreadable) return unreadableText(s.unreadable);
  return s.status ? statusText(s.status) : "No page yet.";
}

/** Used by counts for Home's cards, by subject id. */
export const CardRowsContext = createContext<{ counts: Map<string, number>; counting: boolean }>({ counts: new Map(), counting: false });

export function ProjectCard({ s, items }: { s: SubjectSummary; items: Activity[] | null }) {
  const shot = useCardShot(s, items);
  const used = useContext(CardRowsContext);
  const href = subjectHref(s.id);
  return (
    <li className="pcard">
      <a className="pcard-media" href={href} tabIndex={-1} aria-hidden="true">
        {shot ? (
          <img src={shot} alt="" width={1280} height={800} decoding="async" />
        ) : (
          <span className="pcard-tile">
            <SubjectLogo name={s.name} logo={s.logo} size={44} />
          </span>
        )}
      </a>
      <div className="pcard-body">
        <div className="pcard-head">
          <SubjectLogo name={s.name} logo={s.logo} size={20} />
          <a className="pcard-name" href={href}>
            {s.name}
          </a>
          {!shot && s.hasPage && <CardPicturesMenu id={s.id} name={s.name} />}
          <SaveStar id={s.id} name={s.name} />
        </div>
        <p className="pcard-line">{lineOf(s)}</p>
        {s.hasPage && <CardRows glance={s.glance} used={used.counting && !used.counts.get(s.id) ? null : (used.counts.get(s.id) ?? 0)} />}
        <div className="pcard-foot">
          <CategoryChip category={s.category} />
          <PlayButton app={s.app} name={s.name} />
          <a className="pcard-dive" href={href} aria-label={`Dive in: ${s.name}`}>
            Dive in
          </a>
        </div>
      </div>
    </li>
  );
}

export function ProjectRow({ s }: { s: SubjectSummary }) {
  const href = subjectHref(s.id);
  return (
    <li className="prow">
      <SubjectLogo name={s.name} logo={s.logo} size={40} />
      <div className="prow-main">
        <div className="prow-head">
          <a className="prow-name" href={href}>
            {s.name}
          </a>
          <SaveStar id={s.id} name={s.name} />
        </div>
        <p className="prow-line">{lineOf(s)}</p>
      </div>
      <div className="prow-side">
        <CategoryChip category={s.category} />
        <PlayButton app={s.app} name={s.name} />
        <span className="small prow-built">{s.built ? `Last built ${localDate(s.built)}` : s.waiting ? "Reading…" : ""}</span>
      </div>
    </li>
  );
}

/* ---------- Revision 39: Home as a product directory ---------- */

/** How many finished page versions (first page, rebuilds, Deep) a subject has. */
export function versionsOf(id: string, items: Activity[] | null): number {
  return (items ?? []).filter((a) => a.req.subject === id && a.state === "completed" && (isPageJob(a.req) || (a.req.action === ACTIONS.research && a.req.kind === "rebuild"))).length;
}

/** Above this many apps, Home shows Recently updated (one row of three) above Apps (revision 42). */
export const FEW_APPS = 12;
/**
 * Home's sections. Twelve apps or fewer: no Recently updated, one Apps section. More: Recently updated holds the
 * three newest and Apps the rest, so no app appears twice. Pure, for tests.
 */
export function homeSections(rows: SubjectSummary[]): { recent: SubjectSummary[]; apps: SubjectSummary[] } {
  if (rows.length <= FEW_APPS) return { recent: [], apps: rows };
  const recent = recentOf(rows, 3);
  const ids = new Set(recent.map((s) => s.id));
  return { recent, apps: rows.filter((s) => !ids.has(s.id)) };
}

/** Recently updated: pages with a page, the most recently added or rebuilt first, at most six. Pure, for tests. */
export const recentOf = (rows: SubjectSummary[], n = 6): SubjectSummary[] => rows.filter((s) => s.hasPage).sort((a, b) => (b.built ?? b.changed ?? 0) - (a.built ?? a.changed ?? 0) || a.id.localeCompare(b.id)).slice(0, n);

/**
 * A screenshot is usable on a card when it is a real capture: at least 640 pixels wide and wider than tall. A 1 by 1
 * placeholder, an icon or a square logo given as a screenshot is not, and the card shows its logo tile instead.
 */
export const usableShot = (w: number, h: number) => w >= 640 && h > 0 && w / h >= 1.2;

/**
 * The picture box without a usable screenshot (revision 44): the logo at its own size, at most 72 pixels, centred on a
 * pale tint, never enlarged and never cropped; with no logo (or a 1 by 1 placeholder), the first letter at 40 pixels.
 */
export function LogoTile({ name, logo }: { name: string; logo: string | null | undefined }) {
  const [failed, setFailed] = useState<string | null>(null);
  const ok = !!logo && logo.startsWith("data:image/png;base64,") && failed !== logo;
  return (
    <span className="rcard-tile">
      {ok ? (
        <img
          className="rcard-logo"
          src={logo!}
          alt=""
          decoding="async"
          onError={() => setFailed(logo!)}
          onLoad={(e) => {
            if (e.currentTarget.naturalWidth <= 2 || e.currentTarget.naturalHeight <= 2) setFailed(logo!);
          }}
        />
      ) : (
        <span className="rcard-letter" aria-hidden="true">{initialOf(name)}</span>
      )}
    </span>
  );
}

/** The card menu of a page with no usable screenshot: "Add pictures · 0.5 IMD" (revision 47, item 5). */
function CardPicturesMenu({ id, name }: { id: string; name: string }) {
  return (
    <details className="pcard-menu">
      <summary aria-label={`More for ${name}`} title="More">
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="3" cy="8" r="1.4" fill="currentColor" /><circle cx="8" cy="8" r="1.4" fill="currentColor" /><circle cx="13" cy="8" r="1.4" fill="currentColor" /></svg>
      </summary>
      <div className="pcard-menu-list">
        <AddPicturesButton subject={id} className="btn btn-ghost" />
      </div>
    </details>
  );
}

/** One image card: screenshot (or the logo on a tinted tile), logo, name, category, one_line, In charge and the first good_to_know. */
export function RecentCard({ s, items }: { s: SubjectSummary; items: Activity[] | null }) {
  const shot = useCardShot(s, items);
  const href = subjectHref(s.id);
  const isNew = versionsOf(s.id, items) === 1;
  // "In charge" only from the page's short answer, shown whole; no answer at all asks for a rebuild.
  const charge = s.glance?.controlledShort;
  const answered = !!s.glance?.controlled;
  const [unusable, setUnusable] = useState<string | null>(null);
  const useShot = shot && unusable !== shot ? shot : null;
  return (
    <li className="rcard">
      <a className="rcard-media" href={href} tabIndex={-1} aria-hidden="true">
        {useShot ? (
          <img
            className="rcard-shot"
            src={useShot}
            alt=""
            width={1280}
            height={800}
            decoding="async"
            loading="lazy"
            onLoad={(e) => {
              if (!usableShot(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)) setUnusable(useShot);
            }}
            onError={() => setUnusable(useShot)}
          />
        ) : (
          <LogoTile name={s.name} logo={s.logo} />
        )}
      </a>
      <div className="rcard-body">
        <div className="rcard-head">
          <SubjectLogo name={s.name} logo={s.logo} size={20} />
          <a className="rcard-name" href={href}>
            {s.name}
          </a>
          {/* A completed page shown with its logo tile (no usable screenshot) offers Add pictures in the card menu. */}
          {!useShot && s.hasPage && <CardPicturesMenu id={s.id} name={s.name} />}
        </div>
        {(s.category || isNew || !answered) && (
          <p className="chips rcard-chips">
            <CategoryChip category={s.category} />
            {isNew && <span className="chip chip-new">New</span>}
            {!answered && <span className="chip chip-quiet">Needs a rebuild</span>}
          </p>
        )}
        <p className="rcard-line">{lineOf(s)}</p>
        {charge && (
          <p className="rcard-charge">
            <span className="quiet">In charge:</span> {charge}
          </p>
        )}
        {s.glance?.good && <p className="rcard-good">{s.glance.good}</p>}
      </div>
    </li>
  );
}

export interface SharedThing {
  id: string;
  name: string;
  kind: string;
  pages: string[];
}
/** Things at least two pages point at with built_on or paid_in, most used first. Pure, for tests. */
export function sharedThings(pages: { id: string; graph?: { things: { id: string; name: string; kind: string }[]; links: { from: string; type: string; to: string }[] } }[]): SharedThing[] {
  const by = new Map<string, SharedThing>();
  for (const p of pages) {
    for (const l of p.graph?.links ?? []) {
      if (l.type !== "built_on" && l.type !== "paid_in") continue;
      const t = p.graph!.things.find((x) => x.id === l.to);
      const cur = by.get(l.to) ?? { id: l.to, name: t?.name ?? l.to, kind: t?.kind ?? "", pages: [] };
      if (!cur.pages.includes(p.id)) cur.pages.push(p.id);
      by.set(l.to, cur);
    }
  }
  return [...by.values()].filter((x) => x.pages.length >= 2).sort((a, b) => b.pages.length - a.pages.length || a.name.localeCompare(b.name));
}

const KIND_CHIP: Record<string, string> = { app: "App", contract: "Contract", token: "Token", wallet: "Wallet", chain: "Chain" };

export function BuiltOnCards({ things, picked, pick }: { things: SharedThing[]; picked: string | null; pick: (t: SharedThing | null) => void }) {
  if (!things.length) return null;
  return (
    <section className="home-sec" aria-labelledby="built-title">
      <h2 id="built-title">What apps here are built on</h2>
      <ul className="bcards">
        {things.map((t) => (
          <li key={t.id}>
            <button type="button" className="bcard" aria-pressed={picked === t.id} onClick={() => pick(picked === t.id ? null : t)}>
              <span className="bcard-name">{t.name}</span>
              {KIND_CHIP[t.kind] && <span className="chip">{KIND_CHIP[t.kind]}</span>}
              <span className="quiet small">{t.pages.length} apps here</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Cards | Table | Map (revision 42): Cards is the default; Map opens #/map. */
export function AppsSwitch({ view, set }: { view: HomeView; set: (v: HomeView) => void }) {
  return (
    <div className="view-switch" role="group" aria-label="Show as">
      <button type="button" aria-pressed={view === "cards"} onClick={() => set("cards")}>
        Cards
      </button>
      <button type="button" aria-pressed={view === "list"} onClick={() => set("list")}>
        Table
      </button>
      <a className="view-map" href="#/map">
        Map
      </a>
    </div>
  );
}

/** Table | Map: Map opens #/map. */
export function TableMapSwitch() {
  return (
    <div className="view-switch" role="group" aria-label="Show as">
      <button type="button" aria-pressed={true}>
        Table
      </button>
      <a className="view-map" href="#/map">
        Map
      </a>
    </div>
  );
}

/** One row of All apps: App (logo, name, one_line), In charge, Built on, Used by. */
/** "Ethereum and IMD" → ["Ethereum", "IMD"]: Built on names from the short answer only. Pure. */
export const builtOnNamesOf = (short: string | undefined): string[] =>
  (short ?? "")
    .split(/\s*,\s*|\s+and\s+|\s*&\s*|\s*\+\s*/)
    .map((x) => x.trim())
    .filter((x, i, a) => x && a.indexOf(x) === i);
/** At most three names, then "+N". */
const upToThreeNames = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3}` : names.join(", "));

export function AppRow({ s, used, showUsed = true }: { s: SubjectSummary; used: number | null; showUsed?: boolean }) {
  const href = subjectHref(s.id);
  const charge = s.glance?.controlledShort;
  const built = builtOnNamesOf(s.glance?.builtOnShort);
  const stale = s.hasPage && !s.glance?.controlled;
  return (
    <tr>
      <td className="app-cell">
        <SubjectLogo name={s.name} logo={s.logo} size={40} />
        <span className="app-text">
          <span className="app-name-row">
            <a className="app-name" href={href}>
              {s.name}
            </a>
            {stale && <span className="chip chip-quiet chip-rebuild">Needs a rebuild</span>}
          </span>
          <span className="app-line">{lineOf(s)}</span>
        </span>
      </td>
      <td className={charge ? "" : "quiet"}>{charge || <span aria-label="Not known">–</span>}</td>
      <td className={built.length ? "" : "quiet"}>{built.length ? upToThreeNames(built) : <span aria-label="Not known">–</span>}</td>
      {showUsed && <td className="num">{s.hasPage ? (used === null ? "…" : used.toLocaleString("en-US")) : ""}</td>}
      <td className="star-cell"><SaveStar id={s.id} name={s.name} /></td>
    </tr>
  );
}
