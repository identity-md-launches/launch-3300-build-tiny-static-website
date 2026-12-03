/**
 * The explorer's views (revision 38): At a glance and Checked against the contracts on a project page, Connections,
 * Home's three card rows, and the map (#/map). Every part reads src/graph.ts; a page without the data shows none of it.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ANSWER_KEYS,
  ANSWER_TITLES,
  LINK_TYPES,
  LINK_WORDS,
  NOT_CHECKED,
  SAMPLE_PAGES,
  connectionRows,
  isNotChecked,
  layoutMap,
  oneLine,
  pageOfId,
  pagesPointingAt,
  usedByLinks,
  whatOf,
  graphIdOf,
  type GraphPage,
  type LinkType,
  type MapBox,
} from "./graph";
import type { Page } from "./page";
import { subjectHref } from "./route";
import { startCheck, useSuggest } from "./Suggest";

/** "L14" → "line 14"; any other id as written. */
export const lineWord = (id: string) => (/^L\d+$/i.test(id) ? `line ${id.slice(1)}` : `line ${id}`);

/* ---------- At a glance ---------- */

export function AtAGlance({ page, openLines }: { page: Page; openLines: (ids: string[]) => void }) {
  const a = page.answers;
  if (!a) return null;
  return (
    <section className="ov-section glance" aria-labelledby="glance-title">
      <h2 id="glance-title">At a glance</h2>
      <ul className="glance-cards">
        {ANSWER_KEYS.map((k) => {
          const ans = a[k];
          const text = ans?.text ?? NOT_CHECKED;
          const lines = ans?.lines ?? [];
          const unknown = isNotChecked(text);
          const body = (
            <>
              <h3 className="glance-title">{ANSWER_TITLES[k]}</h3>
              <p className={unknown ? "glance-text muted" : "glance-text"}>{text}</p>
              {lines.length > 0 && <span className="glance-more small">{lines.length === 1 ? "See the line it rests on" : `See the ${lines.length} lines it rests on`}</span>}
            </>
          );
          return (
            <li key={k} className={`glance-card${unknown ? " is-unknown" : ""}`}>
              {lines.length ? (
                <button type="button" className="glance-btn" onClick={() => openLines(lines)}>
                  {body}
                </button>
              ) : (
                <div className="glance-btn is-static">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ---------- Checked against the contracts ---------- */

export function Checklist({ page, openLines, subject }: { page: Page; openLines: (ids: string[]) => void; subject: string }) {
  const rows = page.checklist;
  const s = useSuggest();
  if (!rows?.length) return null;
  return (
    <section className="ov-section checklist" aria-labelledby="check-title">
      <h2 id="check-title">Checked against the contracts</h2>
      <dl className="check-rows">
        {rows.map((r) => {
          const unknown = isNotChecked(r.a);
          return (
            <div key={r.q} className={`check-row${unknown ? " is-unknown" : ""}`}>
              <dt>{r.q}</dt>
              <dd>
                <span>{r.a}</span>
                {r.lines.length > 0 && (
                  <button type="button" className="linklike small check-lines" onClick={() => openLines(r.lines)}>
                    {r.lines.map(lineWord).join(", ")}
                  </button>
                )}
                {unknown && (
                  <button type="button" className="btn btn-small check-ask" onClick={() => startCheck(s, r.q, subjectHref(subject, "suggest-changes"))}>
                    Ask the swarm to check
                  </button>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

/* ---------- Connections ---------- */

export function Connections({ me, pages, openLines, loading = false }: { me: GraphPage; pages: GraphPage[]; openLines: (ids: string[]) => void; loading?: boolean }) {
  const rows = connectionRows(me, pages);
  const users = usedByLinks(me.id, pages);
  if (!rows.length && !users.length) return null;
  return (
    <section className="ov-section connections" aria-labelledby="conn-title">
      <div className="conn-head">
        <h2 id="conn-title">Connections</h2>
        <a className="btn btn-small" href={`#/map?focus=${encodeURIComponent(me.id)}`}>
          See it on the map
        </a>
      </div>
      <dl className="conn-rows">
        {rows.map((r) => (
          <div key={r.title} className="conn-row">
            <dt>{r.title}</dt>
            <dd>
              <ul className="conn-list">
                {r.entries.map((e) => (
                  <li key={e.id + e.type}>
                    {e.page ? <a href={subjectHref(e.page.id)}>{e.name}</a> : <span title={e.id}>{e.name}</span>}{" "}
                    <button type="button" className="linklike small" onClick={() => openLines([e.line])}>
                      {lineWord(e.line)}
                    </button>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ))}
        {users.length > 0 && (
          <div className="conn-row">
            <dt>Used by</dt>
            <dd>
              <ul className="conn-list">
                {users.map((u) => (
                  <li key={u.page.id}>
                    <a href={subjectHref(u.page.id)}>{u.page.name}</a>{" "}
                    <a className="small" href={subjectHref(u.page.id, `line-${u.line}`)} title={`Open ${u.page.name}'s ${lineWord(u.line)}: it says it is ${LINK_WORDS[u.type]} this page`}>
                      {lineWord(u.line)}
                    </a>
                  </li>
                ))}
              </ul>
              {loading && <p className="small muted">Still reading other pages: more may appear.</p>}
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}

/* ---------- Home card rows ---------- */

/** `used`: null while other pages are still being read, so the count is not final. */
export function CardRows({ glance, used }: { glance: { controlled?: string; builtOn?: string } | undefined; used: number | null }) {
  if (!glance) return <p className="card-rows-none small">Needs a rebuild</p>;
  return (
    <dl className="card-rows small">
      <div>
        <dt>Controlled by</dt>
        <dd title={glance.controlled}>{oneLine(glance.controlled ?? NOT_CHECKED, 48)}</dd>
      </div>
      <div>
        <dt>Built on</dt>
        <dd title={glance.builtOn}>{oneLine(glance.builtOn ?? NOT_CHECKED, 48)}</dd>
      </div>
      <div>
        <dt>Used by</dt>
        <dd className="num">{used === null ? "Counting…" : used === 0 ? "No pages yet" : `${used} ${used === 1 ? "page" : "pages"}`}</dd>
      </div>
    </dl>
  );
}

/* ---------- Map ---------- */

const KIND_WORDS: Record<MapBox["kind"], string> = { app: "App", contract: "Contract", token: "Token", wallet: "Wallet", chain: "Chain", subject: "App", unknown: "" };

export function MapView({ pages: live, focus, sample, loading = false }: { pages: GraphPage[]; focus: string | null; sample: boolean; loading?: boolean }) {
  const pages = sample ? SAMPLE_PAGES : live;
  const [on, setOn] = useState<Set<LinkType>>(() => new Set(LINK_TYPES));
  const [picked, setPicked] = useState<string | null>(focus ? `s:${focus}` : null);
  const scroller = useRef<HTMLDivElement>(null);
  const layout = useMemo(() => layoutMap(pages, on), [pages, on]);
  const withLinks = pages.filter((p) => p.links.length > 0);
  const byKey = new Map(layout.boxes.map((b) => [b.key, b] as const));
  // Centre the focused subject in the map's own scroll box once it is drawn.
  useEffect(() => {
    const b = focus ? byKey.get(`s:${focus}`) : undefined;
    const el = scroller.current;
    if (!b || !el) return;
    el.scrollLeft = Math.max(0, b.x + layout.boxW / 2 - el.clientWidth / 2);
    el.scrollTop = Math.max(0, b.y + layout.boxH / 2 - el.clientHeight / 2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, layout]);
  const sel = picked ? byKey.get(picked) : undefined;
  const used = new Set(layout.edges.map((e) => e.type));
  return (
    <section className="tab mapview" aria-labelledby="map-title">
      <h1 id="map-title" tabIndex={-1}>
        Map
      </h1>
      <p className="lead">Who can change each app, and what it is built on. Click a box to see what it is.</p>
      {sample && <p className="warn">Sample data, to show how the map reads. Nothing here comes from the record.</p>}
      {!sample && loading && (
        <p className="small muted" role="status">
          Reading the record: {withLinks.length} {withLinks.length === 1 ? "page" : "pages"} with connections so far.
        </p>
      )}
      {withLinks.length < 2 ? (
        <p className="small">
          {withLinks.length === 0 ? "No page has connections yet." : "Only one page has connections yet."} The map needs at least two. Pages get connections when they are rebuilt.{" "}
          <a href="#/map?sample">See the map with sample data</a>.
        </p>
      ) : (
        <>
          <div className="map-chips" role="group" aria-label="Show link types">
            {LINK_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                className="chip"
                aria-pressed={on.has(t)}
                onClick={() =>
                  setOn((cur) => {
                    const n = new Set(cur);
                    if (n.has(t)) n.delete(t);
                    else n.add(t);
                    return n;
                  })
                }
              >
                {LINK_WORDS[t]}
              </button>
            ))}
          </div>
          <div className="map-wrap">
            <div className="map-scroll" ref={scroller} tabIndex={0} aria-label="Map of apps and what they connect to; scrolls sideways">
              <div className="map-canvas" style={{ width: layout.width, height: layout.height + 32 }}>
                <div className="map-cols" aria-hidden="true" style={{ width: layout.width }}>
                  <span style={{ left: 16, width: layout.boxW }}>Who can change it</span>
                  <span style={{ left: 16 + (layout.width - 32 - layout.boxW) / 2, width: layout.boxW }}>Apps</span>
                  <span style={{ left: layout.width - 16 - layout.boxW, width: layout.boxW }}>What they're built on</span>
                </div>
                <svg className="map-svg" width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} role="presentation" aria-hidden="true">
                  <defs>
                    <marker id="map-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                      <path d="M0 0L10 5L0 10z" fill="currentColor" />
                    </marker>
                  </defs>
                  {layout.edges.map((e) => {
                    const hot = picked === e.from || picked === e.to;
                    return (
                      <g key={`${e.from}>${e.to}>${e.type}`} className={`map-edge${e.type === "unknown" ? " is-unknown" : ""}${hot ? " is-hot" : ""}`}>
                        <path d={e.d} fill="none" markerEnd={e.type === "unknown" ? undefined : "url(#map-arrow)"} />
                      </g>
                    );
                  })}
                  {/* Labels after every arrow, each in its own lane, so no arrow crosses a label. */}
                  {layout.edges.map((e) =>
                    e.lw ? (
                      <g key={`l:${e.from}>${e.to}>${e.type}`} className={`map-label${picked === e.from || picked === e.to ? " is-hot" : ""}`}>
                        <rect x={e.lx - e.lw / 2} y={e.ly - e.lh / 2} width={e.lw} height={e.lh} rx={4} />
                        <text x={e.lx} y={e.ly} textAnchor="middle" dominantBaseline="central">
                          {e.label}
                        </text>
                      </g>
                    ) : null,
                  )}
                </svg>
                {layout.boxes.map((b) => (
                  <button
                    key={b.key}
                    type="button"
                    className={`map-box map-${b.kind}${picked === b.key ? " is-picked" : ""}`}
                    style={{ left: b.x, top: b.y + 32, width: layout.boxW, height: layout.boxH }}
                    aria-pressed={picked === b.key}
                    onClick={() => setPicked(picked === b.key ? null : b.key)}
                    disabled={b.kind === "unknown"}
                  >
                    <span className="map-name">{b.name}</span>
                    {b.kind !== "unknown" && <span className="map-kind">{KIND_WORDS[b.kind]}</span>}
                  </button>
                ))}
              </div>
            </div>
            {sel && <MapPanel box={sel} pages={pages} sample={sample} onClose={() => setPicked(null)} />}
          </div>
          {!used.size && <p className="small">Every link type is switched off. Switch one on above.</p>}
        </>
      )}
    </section>
  );
}

function MapPanel({ box, pages, sample, onClose }: { box: MapBox; pages: GraphPage[]; sample: boolean; onClose: () => void }) {
  const page = box.subject ? pages.find((p) => p.id === box.subject) : pageOfId(box.id, pages);
  const what = whatOf(box.id, pages, box.subject);
  const users = box.subject ? usedByLinks(box.subject, pages).map((u) => u.page) : pagesPointingAt(box.id, pages);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => ref.current?.focus(), [box.key]);
  return (
    <aside className="map-panel" aria-labelledby="map-panel-title" ref={ref} tabIndex={-1}>
      <div className="map-panel-head">
        <h2 id="map-panel-title">{box.name}</h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      <p className="mono small map-id">{box.id}</p>
      {box.subject && box.subject !== box.id && <p className="mono small map-id">Page: {box.subject}</p>}
      {what && <p>{what}</p>}
      <h3 className="small">{box.subject ? "Used by" : "Pages that use it"}</h3>
      {users.length ? (
        <ul className="map-users">
          {users.map((u) => (
            <li key={u.id}>{sample ? u.name : <a href={subjectHref(u.id)}>{u.name}</a>}</li>
          ))}
        </ul>
      ) : (
        <p className="small muted">None yet.</p>
      )}
      {page && !sample && (
        <a className="btn btn-primary" href={subjectHref(page.id)}>
          Open its page
        </a>
      )}
    </aside>
  );
}

/** The GraphPage of the page shown, merged over the digest's (the page itself is newer). */
export function withOwn(pages: GraphPage[], me: GraphPage | null): GraphPage[] {
  if (!me) return pages;
  return [...pages.filter((p) => p.id !== me.id), me];
}
export { graphIdOf };
