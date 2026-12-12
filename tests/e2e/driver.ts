import { parse, type HTMLElement } from "node-html-parser";
import { crc32, deflateSync } from "node:zlib";
export const BASE = "http://127.0.0.1:3000";
export type Page = { url: string; status: number; html: string; buf: Buffer; type: string };
/** A tiny browser: cookie jar + redirects + real form submission (hidden inputs included), enough to drive server-rendered forms. No JavaScript, no layout. */
export class Browser {
  jar = new Map<string, string>(); last!: Page; cookieLog: string[] = []; headers: Record<string, string> = {};
  private cookies() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "); }
  private store(res: Response) {
    for (const c of res.headers.getSetCookie()) { this.cookieLog.push(c); const [pair = "", ...attrs] = c.split(";"); const i = pair.indexOf("="); const k = pair.slice(0, i).trim(), v = pair.slice(i + 1).trim();
      if (/max-age=0/i.test(attrs.join(";")) || v === "") this.jar.delete(k); else this.jar.set(k, v); }
  }
  async request(method: string, url: string, body?: FormData): Promise<Page> {
    let cur = url.startsWith("http") ? url : BASE + url, m = method, b = body;
    for (let i = 0; i < 12; i++) {
      const res = await fetch(cur, { method: m, redirect: "manual", headers: { ...this.headers, cookie: this.cookies(), origin: BASE }, body: b }); this.store(res);
      if ([301, 302, 303, 307, 308].includes(res.status)) { cur = new URL(res.headers.get("location")!, cur).toString(); m = "GET"; b = undefined; continue; }
      const buf = Buffer.from(await res.arrayBuffer()); return (this.last = { url: cur, status: res.status, html: buf.toString("utf8"), buf, type: res.headers.get("content-type") ?? "" });
    }
    throw new Error("too many redirects");
  }
  get(path: string) { return this.request("GET", path); }
  doc() { return parse(this.last.html); }
  /** Visible text of the main content area (excludes the framework's script payload). */
  text() { return (this.doc().querySelector("main")?.text ?? "").replace(/\s+/g, " ").trim(); }
  forms() { return this.doc().querySelectorAll("form"); }
  form(opts: { field?: string; button?: string; text?: string } = {}): HTMLElement {
    const f = this.forms().find(f => (!opts.field || f.querySelector(`[name="${opts.field}"]`)) && (!opts.button || f.querySelectorAll("button").some(x => x.text.includes(opts.button!))) && (!opts.text || f.text.includes(opts.text)));
    if (!f) throw new Error(`form not found ${JSON.stringify(opts)} on ${this.last.url}`); return f;
  }
  async submit(form: HTMLElement, values: Record<string, string | boolean | Blob> = {}, submitter?: { name: string; value: string }, url?: string): Promise<Page> {
    const fd = new FormData();
    for (const el of form.querySelectorAll("input, select, textarea")) {
      const name = el.getAttribute("name"); if (!name || name in values) continue;
      const tag = el.tagName.toLowerCase(), type = (el.getAttribute("type") ?? "text").toLowerCase();
      if (tag === "input") { if (type === "checkbox" || type === "radio") { if (el.hasAttribute("checked")) fd.append(name, el.getAttribute("value") ?? "on"); } else if (!["file", "submit", "button"].includes(type)) fd.append(name, el.getAttribute("value") ?? ""); }
      else if (tag === "select") { const o = el.querySelectorAll("option"); const sel = o.find(x => x.hasAttribute("selected")) ?? o[0]; if (sel) fd.append(name, sel.getAttribute("value") ?? sel.text); }
      else fd.append(name, el.text);
    }
    for (const [k, v] of Object.entries(values)) { if (v === false) continue; if (v instanceof Blob) fd.append(k, v, "receipt.png"); else fd.append(k, v === true ? "on" : v); }
    if (submitter) fd.append(submitter.name, submitter.value);
    return this.request("POST", url ?? this.last.url, fd);
  }
}
const chunk = (type: string, data: Buffer) => { const body = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(crc32(body)); return Buffer.concat([n, body, c]); };
/** A real, complete 1x1 PNG; `padding` bytes of extra chunk make it as large as a phone photo. */
export function pngBytes(padding = 0): Uint8Array<ArrayBuffer> {
  const head = Buffer.alloc(13); head.writeUInt32BE(1, 0); head.writeUInt32BE(1, 4); head[8] = 8;
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head), ...(padding ? [chunk("teXt", Buffer.alloc(padding, 1))] : []), chunk("IDAT", deflateSync(Buffer.from([0, 7]))), chunk("IEND", Buffer.alloc(0))]));
}
export const PNG = new Blob([pngBytes()], { type: "image/png" });
export const FAKE = new Blob([new TextEncoder().encode("<html><script>alert(1)</script></html>")], { type: "image/png" });   // claims PNG, is HTML
