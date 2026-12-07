// EZ PICKER mini popup: summoned at the cursor by ALT-pick or the hotkey, can be pinned open.
import { describe, fromLch, parseHex, toHex } from "./color-convert.js";
import { hsv2rgb } from "../color-models.js";
import { drawPicker } from "./picker-render.js";
import { hitCircle, ringHue, squareToAB, triToHA, insideTriangle, hitDisc, discToHA, discMax } from "./picker-math.js";
import { createSlider } from "./slider-widget.js";
import { loadList, saveList } from "./store.js";
import { placeNearCursor, setMiniSize } from "./mini-position.js";

const T = window.__TAURI__;
const { invoke } = T.core;
const { listen } = T.event;
const win = T.window.getCurrentWindow();
const $ = (id) => document.getElementById(id);
const lsGet = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

const DEFAULT_QUICK = ["#9b4ee8", "#5b9bff", "#4ba8ff", "#ee5f9a", "#ffa98a", "#4fe3b0"];
const RENDER_SHAPE = { square: "circle", disc: "disc", triangle: "triangle" };
const st = {
  rgb: [0.557, 0.337, 0.824],
  model: "oklch",
  shape: ["square", "disc", "triangle"].includes(lsGet("ez.mini.shape")) ? lsGet("ez.mini.shape") : "square",
  hues: { lch: 278, hsv: 268 },
  pk: { h: 278, a: 48, b: 72 },
  offset: "bottom-right",
  pinned: lsGet("ez.mini.pinned") === "1",
  quick: loadList("ez.quick", DEFAULT_QUICK),
};

// ---------- color <-> picker coordinates ----------
function pkFromRgb() {
  const d = describe(st.rgb, st.hues);
  if (d.lch.c >= 0.5) st.hues.lch = d.lch.h;
  if (d.hsv.s >= 0.5 && d.hsv.v >= 0.5) st.hues.hsv = d.hsv.h;
  return st.model === "oklch" ? { h: d.lch.h, a: d.lch.c, b: d.lch.l } : { h: d.hsv.h, a: d.hsv.s, b: d.hsv.v };
}
function pkToRgb(pk) {
  return st.model === "oklch" ? fromLch({ l: pk.b, c: pk.a, h: pk.h }) : hsv2rgb(pk.h / 360, pk.a / 100, pk.b / 100);
}

// ---------- CSP send (throttled, with a final send on release) ----------
let lastSend = 0, sendTimer = null, pendingHex = null;
function pushToCsp(hex, final = false) {
  pendingHex = hex;
  const fire = () => { sendTimer = null; lastSend = performance.now(); invoke("set_csp_color", { hex: pendingHex }).catch(() => {}); };
  const gap = performance.now() - lastSend;
  if (final) { clearTimeout(sendTimer); fire(); } else if (gap >= 200) fire(); else if (!sendTimer) sendTimer = setTimeout(fire, 200 - gap);
}

// ---------- state changes ----------
function setRgb(rgb, source) {
  st.rgb = rgb.map((v) => Math.max(0, Math.min(1, v)));
  st.pk = pkFromRgb();
  schedule();
  if (source !== "csp") pushToCsp(toHex(st.rgb));
}
function setFromPicker(pk, final = false) {
  st.pk = pk;
  st.rgb = pkToRgb(pk);
  if (st.model === "oklch") st.hues.lch = pk.h; else st.hues.hsv = pk.h;
  schedule();
  pushToCsp(toHex(st.rgb), final);
}

// ---------- picker interaction ----------
const canvas = $("mp");
const vslider = createSlider($("mv"), {
  vertical: true,
  onInput: (f) => setFromPicker({ ...st.pk, b: f * 100 }),
  onChange: () => pushToCsp(toHex(st.rgb), true),
});
let drag = null;
const point = (e) => {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * canvas.width, y: ((e.clientY - r.top) / r.height) * canvas.height };
};
function applyDrag(p) {
  const S = canvas.width;
  if (drag === "ring") setFromPicker({ ...st.pk, h: ringHue(S, p.x, p.y) });
  else if (drag === "square") { const ab = squareToAB(S, p.x, p.y); setFromPicker({ ...st.pk, a: ab.a, b: ab.b }); }
  else if (drag === "disc") { const ha = discToHA(S, p.x, p.y, discMax(st.model)); setFromPicker({ ...st.pk, h: ha.h, a: ha.a }); }
  else if (drag === "tri") { const ha = triToHA(S, p.x, p.y); setFromPicker({ ...st.pk, h: ha.h, a: ha.a }); }
}
canvas.addEventListener("pointerdown", (e) => {
  const p = point(e), S = canvas.width;
  if (st.shape === "square") drag = hitCircle(S, p.x, p.y);
  else if (st.shape === "disc") drag = hitDisc(S, p.x, p.y) ? "disc" : null;
  else drag = insideTriangle(S, p.x, p.y) ? "tri" : null;
  if (!drag) return;
  canvas.setPointerCapture(e.pointerId);
  applyDrag(p);
});
canvas.addEventListener("pointermove", (e) => { if (drag) applyDrag(point(e)); });
const endDrag = () => { if (!drag) return; drag = null; pushToCsp(toHex(st.rgb), true); };
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);

// ---------- rendering ----------
let raf = 0;
function schedule() { if (!raf) raf = requestAnimationFrame(render); }
function render() {
  raf = 0;
  const { h, a, b } = st.pk;
  drawPicker(canvas, { model: st.model, shape: RENDER_SHAPE[st.shape], h, a, b, markerRGB: st.rgb });
  const stops = [100, 75, 50, 25, 0].map((bb) => toHex(pkToRgb({ h, a, b: bb })));
  vslider.setGradient(`linear-gradient(to bottom, ${stops.join(",")})`);
  if (!vslider.dragging) vslider.setValue(b / 100);
}
function renderQuick() {
  const host = $("mquick");
  const items = st.quick.slice(0, 5).map((hex) => {
    const s = document.createElement("div");
    s.className = "sw"; s.style.background = hex; s.title = hex.toUpperCase();
    s.addEventListener("click", () => { const rgb = parseHex(hex); if (rgb) { setRgb(rgb, "ui"); pushToCsp(hex, true); } });
    return s;
  });
  const add = document.createElement("div");
  add.className = "sw add"; add.textContent = "+"; add.title = "Add current color";
  add.addEventListener("click", () => {
    const hex = toHex(st.rgb);
    if (!st.quick.includes(hex)) st.quick = [...st.quick, hex].slice(-10);
    saveList("ez.quick", st.quick);
    renderQuick();
  });
  host.replaceChildren(...items, add);
}

// ---------- chrome ----------
function setShape(s) {
  st.shape = s;
  lsSet("ez.mini.shape", s);
  for (const b of $("shapes").children) b.classList.toggle("on", b.dataset.shape === s);
  schedule();
}
$("shapes").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setShape(b.dataset.shape); });
function setPinned(on) {
  st.pinned = on;
  lsSet("ez.mini.pinned", on ? "1" : "0");
  $("pin").classList.toggle("on", on);
  $("pin").title = on ? "Pinned: stays open (click to unpin)" : "Pin (keep open)";
  invoke("set_palette_pinned", { pinned: on }).catch(() => {});
}
$("pin").addEventListener("click", () => setPinned(!st.pinned));
$("mclose").addEventListener("click", () => win.hide());
document.addEventListener("keydown", (e) => { if (e.key === "Escape") win.hide(); });
window.addEventListener("storage", (e) => { if (e.key === "ez.quick") { st.quick = loadList("ez.quick", DEFAULT_QUICK); renderQuick(); } });

// ---------- boot + events ----------
const modelFromWheel = (w) => (w === "hsv" || w === "hsl" ? "hsv" : "oklch");
function applySettings(s) {
  if (!s) return;
  if (s.palette_offset) st.offset = s.palette_offset;
  if (s.wheel_type) {
    const m = modelFromWheel(s.wheel_type);
    if (m !== st.model) { st.model = m; st.pk = pkFromRgb(); schedule(); }
  }
}
function setDot(connected) { $("dot").classList.toggle("ok", !!connected); }

async function bootstrap() {
  setShape(st.shape);
  setPinned(st.pinned);
  renderQuick();
  st.pk = pkFromRgb();
  render();
  await setMiniSize(win).catch((e) => console.warn("setMiniSize:", e));

  listen("connection-status", (evt) => {
    const ok = evt.payload?.status === "connected";
    setDot(ok);
    if (ok) invoke("get_csp_color").catch(() => {});
  });
  listen("color-update", (evt) => {
    if (drag || performance.now() - lastSend < 900) return;
    const { r, g, b } = evt.payload;
    const rgb = [r / 255, g / 255, b / 255];
    if (toHex(rgb) === toHex(st.rgb)) return;
    setRgb(rgb, "csp");
  });
  listen("show-palette", async (evt) => {
    const { x, y, r, g, b } = evt.payload;
    if (r != null && g != null && b != null) setRgb([r / 255, g / 255, b / 255], "csp");
    // Pinned and already on screen: just refresh the color, don't jump to the cursor.
    if (st.pinned && (await win.isVisible().catch(() => false))) return;
    await placeNearCursor(win, x, y, st.offset);
  });
  listen("palette-offset-changed", (evt) => { if (evt.payload) st.offset = evt.payload; });
  listen("wheel-type-changed", (evt) => applySettings({ wheel_type: evt.payload }));
  listen("settings-changed", (evt) => applySettings(evt.payload));

  try { applySettings(await invoke("get_settings")); } catch (e) { console.warn("get_settings:", e); }
  invoke("connection_status").then((s) => setDot(s === "connected")).catch(() => {});
  try {
    const ok = await invoke("try_reconnect_session");
    if (!ok) invoke("start_qr_scan").catch((e) => console.warn("start_qr_scan:", e));
  } catch (e) { console.warn("try_reconnect_session:", e); }
}
bootstrap();
