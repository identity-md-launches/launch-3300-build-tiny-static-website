/**
 * A small DOM, just enough for react-dom/client to mount a component, run its effects and re-render when their reads
 * finish, so a test can read the markup a component actually shows after its own reads (no jsdom in the dependencies).
 * Import it before anything imports react-dom/client: react-dom checks for a DOM when it loads.
 */
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escAttr = (s: string) => esc(s).replace(/"/g, "&quot;");

class MiniNode {
  childNodes: MiniNode[] = [];
  parentNode: MiniNode | null = null;
  nodeType = 0;
  nodeName = "";
  ownerDocument: MiniDocument | null = null;
  get firstChild(): MiniNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): MiniNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }
  get parentElement(): MiniNode | null {
    return this.parentNode;
  }
  get nextSibling(): MiniNode | null {
    const s = this.parentNode?.childNodes;
    return s ? s[s.indexOf(this) + 1] ?? null : null;
  }
  get previousSibling(): MiniNode | null {
    const s = this.parentNode?.childNodes;
    return s ? s[s.indexOf(this) - 1] ?? null : null;
  }
  appendChild<T extends MiniNode>(c: T): T {
    c.parentNode?.removeChild(c);
    c.parentNode = this;
    this.childNodes.push(c);
    return c;
  }
  insertBefore<T extends MiniNode>(c: T, ref: MiniNode | null): T {
    if (!ref) return this.appendChild(c);
    c.parentNode?.removeChild(c);
    c.parentNode = this;
    this.childNodes.splice(this.childNodes.indexOf(ref), 0, c);
    return c;
  }
  removeChild<T extends MiniNode>(c: T): T {
    const i = this.childNodes.indexOf(c);
    if (i >= 0) this.childNodes.splice(i, 1);
    c.parentNode = null;
    return c;
  }
  contains(n: MiniNode | null): boolean {
    for (let x = n; x; x = x.parentNode) if (x === this) return true;
    return false;
  }
  addEventListener() {}
  removeEventListener() {}
  dispatchEvent() {
    return true;
  }
  get textContent(): string {
    return this.childNodes.map((c) => c.textContent).join("");
  }
  set textContent(v: string) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    if (v) this.appendChild(this.ownerDocument!.createTextNode(String(v)));
  }
  serialize(): string {
    return this.childNodes.map((c) => c.serialize()).join("");
  }
}

class MiniText extends MiniNode {
  data: string;
  constructor(doc: MiniDocument, data: string, type = 3) {
    super();
    this.nodeType = type;
    this.nodeName = type === 3 ? "#text" : "#comment";
    this.ownerDocument = doc;
    this.data = data;
  }
  get nodeValue() {
    return this.data;
  }
  set nodeValue(v: string) {
    this.data = String(v);
  }
  get textContent() {
    return this.nodeType === 3 ? this.data : "";
  }
  set textContent(v: string) {
    this.data = String(v);
  }
  serialize() {
    return this.nodeType === 3 ? esc(this.data) : `<!--${this.data}-->`;
  }
}

class MiniElement extends MiniNode {
  tagName: string;
  namespaceURI: string;
  attrs = new Map<string, string>();
  style: Record<string, unknown> & { setProperty(k: string, v: string): void; removeProperty(k: string): void };
  raw: string | null = null;
  value = "";
  checked = false;
  constructor(doc: MiniDocument, tag: string, ns = "http://www.w3.org/1999/xhtml") {
    super();
    this.nodeType = 1;
    this.ownerDocument = doc;
    this.namespaceURI = ns;
    this.tagName = ns.endsWith("xhtml") ? tag.toUpperCase() : tag;
    this.nodeName = this.tagName;
    const style: Record<string, unknown> = {};
    this.style = Object.assign(style, { setProperty: (k: string, v: string) => void (style[k] = v), removeProperty: (k: string) => void delete style[k] });
  }
  setAttribute(k: string, v: unknown) {
    this.attrs.set(k, String(v));
  }
  setAttributeNS(_ns: string | null, k: string, v: unknown) {
    this.attrs.set(k, String(v));
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null;
  }
  hasAttribute(k: string) {
    return this.attrs.has(k);
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  removeAttributeNS(_ns: string | null, k: string) {
    this.attrs.delete(k);
  }
  get innerHTML() {
    return this.raw ?? this.serialize();
  }
  set innerHTML(v: string) {
    this.textContent = "";
    this.raw = v;
  }
  focus() {
    this.ownerDocument!.activeElement = this;
  }
  blur() {}
  click() {}
  showModal() {}
  close() {}
  getBoundingClientRect() {
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
  serialize(): string {
    const tag = this.tagName.toLowerCase();
    const attrs = [...this.attrs].map(([k, v]) => ` ${k}="${escAttr(v)}"`).join("");
    if (VOID.has(tag)) return `<${tag}${attrs}>`;
    return `<${tag}${attrs}>${this.raw ?? super.serialize()}</${tag}>`;
  }
  get outerHTML() {
    return this.serialize();
  }
}

class MiniDocument extends MiniNode {
  documentElement: MiniElement;
  body: MiniElement;
  activeElement: MiniElement | null = null;
  defaultView: unknown = null;
  constructor() {
    super();
    this.nodeType = 9;
    this.nodeName = "#document";
    this.ownerDocument = null;
    this.documentElement = new MiniElement(this, "html");
    this.body = new MiniElement(this, "body");
    this.appendChild(this.documentElement);
    this.documentElement.appendChild(this.body);
    this.activeElement = this.body;
  }
  createElement(tag: string) {
    return new MiniElement(this, tag);
  }
  createElementNS(ns: string, tag: string) {
    return new MiniElement(this, tag, ns);
  }
  createTextNode(data: string) {
    return new MiniText(this, data);
  }
  createComment(data: string) {
    return new MiniText(this, data, 8);
  }
}

const g = globalThis as Record<string, unknown>;
if (!g.document) {
  const document = new MiniDocument();
  class HTMLIFrameElement {}
  const win: Record<string, unknown> = {
    document,
    event: undefined,
    HTMLIFrameElement,
    addEventListener() {},
    removeEventListener() {},
    location: { hash: "", href: "http://localhost/", pathname: "/", search: "", origin: "http://localhost" },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    requestAnimationFrame: (f: () => void) => setTimeout(f, 0),
    cancelAnimationFrame: (t: ReturnType<typeof setTimeout>) => clearTimeout(t),
  };
  document.defaultView = win;
  g.window = win;
  g.document = document;
  g.HTMLIFrameElement = HTMLIFrameElement;
}

/** Mounts an element with react-dom/client; html() is the markup it shows now. */
export async function mount(el: unknown) {
  const { createRoot } = await import("react-dom/client");
  const doc = g.document as MiniDocument;
  const box = doc.createElement("div");
  doc.body.appendChild(box);
  const root = createRoot(box as unknown as Element);
  root.render(el as Parameters<typeof root.render>[0]);
  return {
    html: () => box.serialize(),
    unmount: () => {
      root.unmount();
      doc.body.removeChild(box);
    },
  };
}

/** Lets React and pending reads run until cond() holds (or throws after ms). */
export async function until(cond: () => boolean, ms = 3000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error("timed out waiting for the component");
    await new Promise((r) => setTimeout(r, 5));
  }
}
