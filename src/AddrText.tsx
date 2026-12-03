/**
 * The address rule inside sentences (revision 42): every 0x address in running text shows in monospace at 13px,
 * shortened as 0x1234…abcd, with the full address as its tooltip and accessible name. A shortened address never wraps.
 */
import type { ReactNode } from "react";

const ADDR = /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g;

export const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** The text split into plain runs and short addresses. Pure enough for tests: returns strings and elements. */
export function withAddresses(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(ADDR)) {
    const i = m.index ?? 0;
    if (i > last) out.push(text.slice(last, i));
    out.push(
      <code key={`${i}:${m[0]}`} className="mono-addr addr-inline" title={m[0]} aria-label={m[0]}>
        {shortAddr(m[0])}
      </code>,
    );
    last = i + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out.length ? out : [text];
}

export function AddrText({ text }: { text: string }) {
  return <>{withAddresses(text)}</>;
}
