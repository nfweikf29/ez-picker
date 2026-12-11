// EZ PICKER mini popup: summoned at the cursor by ALT-pick or the hotkey, can be pinned open.
import { toHex } from "./color-convert.js";
import { drawPicker } from "./picker-render.js";
import { hitCircle, ringHue, squareToAB, hitDisc, discToHA, discMax } from "./picker-math.js";
import { hitRingTri, triPointToAB } from "./ring-triangle.js";
import { effectiveModel, hueKey, pkFromRgb as modelPkFromRgb, pkToRgb as modelPkToRgb } from "./model.js";
import { createSlider } from "./slider-widget.js";
import { enablePenDrag } from "./pen-drag.js";
import { placeNearCursor, setMiniSize, saveMiniSize } from "./mini-position.js";

const T = window.__TAURI__;
const { invoke } = T.core;
const { listen } = T.event;
const win = T.window.getCurrentWindow();
const $ = (id) => document.getElementById(id);
const lsGet = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

const RENDER_SHAPE = { square: "circle", disc: "disc", triangle: "ringtri" };
const st = {
  rgb: [0.557, 0.337, 0.824],
  mode: lsGet("ez.mini.mode") === "native" ? "native" : "oklch",
  model: "oklch",
  fixed: lsGet("ez.mini.fixed") !== "0",
  shape: ["square", "disc", "triangle"].includes(lsGet("ez.mini.shape")) ? lsGet("ez.mini.shape") : "square",
  hues: { lch: 278, hsv: 268, hls: 268 },
  pk: { h: 278, a: 48, b: 72 },
  offset: "bottom-right",
  pinned: lsGet("ez.mini.pinned") === "1",
};

// ---------- color <-> picker coordinates ----------
function syncModel() { st.model = effectiveModel(st.mode, st.shape); }
function pkFromRgb() { return modelPkFromRgb(st.model, st.rgb, st.hues); }
function pkToRgb(pk) { return modelPkToRgb(st.model, pk); }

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
  st.hues[hueKey(st.model)] = pk.h;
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
  else if (drag === "square") { const ab = squareToAB(S, p.x, p.y); setFromPicker({ ...st.pk, a: ab.a, b: st.fixed ? st.pk.b : ab.b }); }
  else if (drag === "disc") { const ha = discToHA(S, p.x, p.y, discMax(st.model)); setFromPicker({ ...st.pk, h: ha.h, a: ha.a }); }
  else if (drag === "tri") setFromPicker({ ...st.pk, ...triPointToAB(st.model, S, p.x, p.y, st.pk, st.fixed) });
}
canvas.addEventListener("pointerdown", (e) => {
  const p = point(e), S = canvas.width;
  if (st.shape === "square") drag = hitCircle(S, p.x, p.y);
  else if (st.shape === "disc") drag = hitDisc(S, p.x, p.y) ? "disc" : null;
  else drag = hitRingTri(S, p.x, p.y);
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

// ---------- chrome ----------
function setShape(s) {
  st.shape = s;
  lsSet("ez.mini.shape", s);
  for (const b of $("shapes").children) b.classList.toggle("on", b.dataset.shape === s);
  syncModel();
  st.pk = pkFromRgb();
  schedule();
}
// persist=true also saves the choice as the app-wide "mini popup color model" setting.
function setMode(mode, persist) {
  st.mode = mode;
  lsSet("ez.mini.mode", mode);
  for (const b of $("mmodel").children) b.classList.toggle("on", b.dataset.model === mode);
  syncModel();
  st.pk = pkFromRgb();
  schedule();
  if (persist) invoke("set_wheel_type", { wheelType: mode === "native" ? "hsv" : "oklch" }).catch(() => {});
}
$("mmodel").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setMode(b.dataset.model, true); });
$("mfixed").addEventListener("change", (e) => { st.fixed = e.target.checked; lsSet("ez.mini.fixed", st.fixed ? "1" : "0"); });
$("mfixed").checked = st.fixed;
// remember the size the user drags the popup to
let sizeTimer = 0;
window.addEventListener("resize", () => {
  clearTimeout(sizeTimer);
  sizeTimer = setTimeout(() => saveMiniSize(window.innerWidth, window.innerHeight), 400);
});
// edge/corner grips: borderless windows need us to start the native resize
for (const grip of document.querySelectorAll(".grip")) {
  grip.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    win.startResizeDragging(grip.dataset.dir).catch(() => {});
  });
}
enablePenDrag(win);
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

// ---------- boot + events ----------
const modeFromWheel = (w) => (w === "hsv" || w === "hsl" ? "native" : "oklch");
function applySettings(s) {
  if (!s) return;
  if (s.palette_offset) st.offset = s.palette_offset;
  if (s.wheel_type) { const m = modeFromWheel(s.wheel_type); if (m !== st.mode) setMode(m, false); }
}
function setDot(connected) { $("dot").classList.toggle("ok", !!connected); }

async function bootstrap() {
  syncModel();
  setMode(st.mode, false);
  setShape(st.shape);
  setPinned(st.pinned);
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
