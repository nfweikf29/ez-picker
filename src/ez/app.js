// EZ PICKER full window: wiring between the picker, sliders, CSP and recent colors.
import { describe, setChannel, fromLch, parseHex, toHex } from "./color-convert.js";
import { hsv2rgb } from "../color-models.js";
import { drawPicker } from "./picker-render.js";
import { hitCircle, ringHue, squareToAB, hitDisc, discToHA, discMax } from "./picker-math.js";
import { hitRingTri, triPointToAB } from "./ring-triangle.js";
import { effectiveModel, hueKey, pkFromRgb as modelPkFromRgb, pkToRgb as modelPkToRgb } from "./model.js";
import { enablePenDrag } from "./pen-drag.js";
import { createSlider } from "./slider-widget.js";
import { loadList, saveList, pushRecent } from "./store.js";
import { initCompact } from "./compact.js";
import { initSettingsPanel } from "./settings-panel.js";

const T = window.__TAURI__;
const invoke = T ? T.core.invoke : async () => null;
const listen = T ? T.event.listen : async () => () => {};
const win = T ? T.window.getCurrentWindow() : null;
const $ = (id) => document.getElementById(id);

const DEFAULT_QUICK = ["#9b4ee8", "#5b9bff", "#4ba8ff", "#ee5f9a", "#ffa98a", "#4fe3b0"];
const st = {
  rgb: [0.557, 0.337, 0.824],
  mode: "oklch", model: "oklch", shape: "square", fixed: true,
  hues: { lch: 278, hsv: 268, hls: 268 },
  pk: { h: 278, a: 48, b: 72 },
  recent: loadList("ez.recent"),
  quick: loadList("ez.quick", DEFAULT_QUICK),
};

// ---------- color <-> picker coordinates ----------
// The picker's color model follows the mode toggle (OKLCH vs HSV/HLS) and the shape:
// in HSV/HLS mode the square and circle use HSV and the triangle uses HLS, like CSP.
const RENDER_SHAPE = { square: "circle", disc: "disc", triangle: "ringtri" };
function syncModel() { st.model = effectiveModel(st.mode, st.shape); }
function pkFromRgb() { return modelPkFromRgb(st.model, st.rgb, st.hues); }
function pkToRgb(pk) { return modelPkToRgb(st.model, pk); }

// ---------- CSP bridge ----------
let lastSend = 0, sendTimer = null, pendingHex = null;
function pushToCsp(hex, final = false) {
  const now = performance.now();
  pendingHex = hex;
  const fire = () => {
    sendTimer = null;
    lastSend = performance.now();
    invoke("set_csp_color", { hex: pendingHex }).catch(() => {});
  };
  if (final) { clearTimeout(sendTimer); fire(); return; }
  if (now - lastSend >= 200) fire();
  else if (!sendTimer) sendTimer = setTimeout(fire, 200 - (now - lastSend));
}

// ---------- state changes ----------
function setRgb(rgb, source) {
  st.rgb = rgb.map((v) => Math.max(0, Math.min(1, v)));
  st.pk = pkFromRgb();
  scheduleRefresh();
  if (source !== "csp") pushToCsp(toHex(st.rgb));
}
function setFromPicker(pk, final = false) {
  st.pk = pk;
  st.rgb = pkToRgb(pk);
  st.hues[hueKey(st.model)] = pk.h;
  scheduleRefresh();
  pushToCsp(toHex(st.rgb), final);
}
function commitRecent() {
  st.recent = pushRecent(st.recent, toHex(st.rgb));
  saveList("ez.recent", st.recent);
  renderRecent();
}

// ---------- picker canvas ----------
const canvas = $("picker");
const vslider = createSlider($("vslider"), {
  vertical: true,
  onInput: (f) => setFromPicker({ ...st.pk, b: f * 100 }),
  onChange: () => { pushToCsp(toHex(st.rgb), true); commitRecent(); },
});
const hslider = createSlider($("hslider"), {
  onInput: (f) => setFromPicker({ ...st.pk, b: f * 100 }),
  onChange: () => { pushToCsp(toHex(st.rgb), true); commitRecent(); },
});

let drag = null;
function canvasPoint(e) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * canvas.width, y: ((e.clientY - r.top) / r.height) * canvas.height };
}
function applyDrag(p) {
  const S = canvas.width;
  if (drag === "ring") setFromPicker({ ...st.pk, h: ringHue(S, p.x, p.y) });
  else if (drag === "square") {
    const ab = squareToAB(S, p.x, p.y);
    setFromPicker({ ...st.pk, a: ab.a, b: st.fixed ? st.pk.b : ab.b });
  } else if (drag === "disc") {
    const ha = discToHA(S, p.x, p.y, discMax(st.model));
    setFromPicker({ ...st.pk, h: ha.h, a: ha.a });
  } else if (drag === "tri") {
    setFromPicker({ ...st.pk, ...triPointToAB(st.model, S, p.x, p.y, st.pk, st.fixed) });
  }
}
canvas.addEventListener("pointerdown", (e) => {
  const p = canvasPoint(e);
  if (st.shape === "square") drag = hitCircle(canvas.width, p.x, p.y);
  else if (st.shape === "disc") drag = hitDisc(canvas.width, p.x, p.y) ? "disc" : null;
  else drag = hitRingTri(canvas.width, p.x, p.y);
  if (!drag) return;
  canvas.setPointerCapture(e.pointerId);
  applyDrag(p);
});
canvas.addEventListener("pointermove", (e) => { if (drag) applyDrag(canvasPoint(e)); });
const endDrag = () => {
  if (!drag) return;
  drag = null;
  pushToCsp(toHex(st.rgb), true);
  commitRecent();
};
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);

// ---------- slider rows ----------
const GROUPS = [
  { model: "lch", label: "LCH", ch: [["l", "L", 100, "%"], ["c", "C", 100, "%"], ["h", "H", 360, "°"]] },
  { model: "hls", label: "HLS", ch: [["h", "H", 360, "°"], ["l", "L", 100, "%"], ["s", "S", 100, "%"]] },
  { model: "hsv", label: "HSV", ch: [["h", "H", 360, "°"], ["s", "S", 100, "%"], ["v", "V", 100, "%"]] },
  { model: "rgb", label: "RGB", ch: [["r", "R", 255, ""], ["g", "G", 255, ""], ["b", "B", 255, ""]] },
  { model: "cmyk", label: "CMYK", ch: [["c", "C", 100, "%"], ["m", "M", 100, "%"], ["y", "Y", 100, "%"], ["k", "K", 100, "%"]] },
];
const rows = [];
function applyChannel(model, ch, v) {
  if (ch === "h") st.hues[model] = v;
  setRgb(setChannel(st.rgb, model, ch, v, st.hues), "ui");
}
function buildRows() {
  const host = $("rows");
  for (const g of GROUPS) {
    const box = document.createElement("div");
    box.className = "group";
    for (const [ch, name, max, unit] of g.ch) {
      const row = document.createElement("div");
      row.className = "row";
      row.innerHTML = `<span class="name">${g.label} ${name}</span><div></div><div class="val"><input type="number" step="0.1" /><span class="unit">${unit}</span></div>`;
      const input = row.querySelector("input");
      const slider = createSlider(row.children[1], {
        onInput: (f) => applyChannel(g.model, ch, f * max),
        onChange: () => { pushToCsp(toHex(st.rgb), true); commitRecent(); },
      });
      input.addEventListener("change", () => {
        const v = Math.max(0, Math.min(max, parseFloat(input.value) || 0));
        applyChannel(g.model, ch, v);
        pushToCsp(toHex(st.rgb), true);
        commitRecent();
      });
      box.append(row);
      rows.push({ model: g.model, ch, max, slider, input });
    }
    host.append(box);
  }
}
let gradTimer = 0, lastGrad = 0;
const gradientsNeeded = () => $("panel-sliders").offsetParent !== null && !$("rows").classList.contains("values-only");
function refreshRows() {
  const d = describe(st.rgb, st.hues);
  // Gradients are the costly part: skip them when hidden and limit them while dragging.
  let withGradients = gradientsNeeded();
  const busy = !!drag || vslider.dragging || hslider.dragging || rows.some((r) => r.slider.dragging);
  const now = performance.now();
  if (withGradients && busy && now - lastGrad < 90) {
    withGradients = false;
    if (!gradTimer) gradTimer = setTimeout(() => { gradTimer = 0; lastGrad = 0; scheduleRefresh(); }, 120);
  }
  if (withGradients) lastGrad = now;
  const vals = { lch: d.lch, hls: d.hls, hsv: d.hsv, cmyk: d.cmyk, rgb: { r: d.rgb[0], g: d.rgb[1], b: d.rgb[2] } };
  for (const r of rows) {
    const v = vals[r.model][r.ch];
    if (!r.slider.dragging) r.slider.setValue(v / r.max);
    if (document.activeElement !== r.input) r.input.value = r.model === "rgb" ? Math.round(v) : v.toFixed(1);
    if (!withGradients) continue;
    const stops = [];
    for (let i = 0; i <= 8; i++) stops.push(toHex(setChannel(st.rgb, r.model, r.ch, (r.max * i) / 8, st.hues)));
    r.slider.setGradient(`linear-gradient(to right, ${stops.join(",")})`);
  }
}

// ---------- rendering ----------
let raf = 0;
function scheduleRefresh() { if (!raf) raf = requestAnimationFrame(refresh); }
function refresh() {
  raf = 0;
  const { h, a, b } = st.pk;
  drawPicker(canvas, { model: st.model, shape: RENDER_SHAPE[st.shape], h, a, b, markerRGB: st.rgb });
  const stops = [100, 75, 50, 25, 0].map((bb) => toHex(pkToRgb({ h, a, b: bb })));
  vslider.setGradient(`linear-gradient(to bottom, ${stops.join(",")})`);
  hslider.setGradient(`linear-gradient(to right, ${[...stops].reverse().join(",")})`);
  if (!vslider.dragging) vslider.setValue(b / 100);
  if (!hslider.dragging) hslider.setValue(b / 100);
  refreshRows();
  const hex = toHex(st.rgb);
  $("preview").style.background = hex;
  if (document.activeElement !== $("hex")) { $("hex").value = hex.toUpperCase(); $("hex").classList.remove("bad"); }
}
function swatchEl(hex, onClick, onRemove) {
  const s = document.createElement("div");
  s.className = "sw";
  s.style.background = hex;
  s.title = hex.toUpperCase();
  s.addEventListener("click", onClick);
  if (onRemove) s.addEventListener("contextmenu", (e) => { e.preventDefault(); onRemove(); });
  return s;
}
function pickHex(hex) {
  const rgb = parseHex(hex);
  if (!rgb) return;
  setRgb(rgb, "ui");
  pushToCsp(hex, true);
}
function renderRecent() {
  const host = $("recent");
  host.replaceChildren(...st.recent.slice(0, 24).map((hex) => swatchEl(hex, () => pickHex(hex))));
}
function renderQuick() {
  const host = $("quick");
  const items = st.quick.map((hex, i) => swatchEl(hex, () => pickHex(hex), () => {
    st.quick.splice(i, 1); saveList("ez.quick", st.quick); renderQuick();
  }));
  const add = document.createElement("div");
  add.className = "sw add"; add.textContent = "+"; add.title = "Add current color";
  add.addEventListener("click", addQuick);
  host.replaceChildren(...items, add);
}
function addQuick() {
  const hex = toHex(st.rgb);
  if (!st.quick.includes(hex)) st.quick = [...st.quick, hex].slice(-10);
  saveList("ez.quick", st.quick);
  renderQuick();
  toast("Added to swatches (right-click a swatch to remove)");
}

// ---------- chrome ----------
let toastTimer = 0;
function toast(msg) {
  const t = $("toast");
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
}
function seg(id, attr, on) {
  $(id).addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    for (const x of $(id).children) x.classList.toggle("on", x === b);
    on(b.dataset[attr]);
  });
}
seg("model-seg", "model", (m) => { st.mode = m; syncModel(); st.pk = pkFromRgb(); scheduleRefresh(); });
seg("shape-seg", "shape", (s) => { st.shape = s; syncModel(); st.pk = pkFromRgb(); scheduleRefresh(); });
seg("panel-seg", "panel", (p) => { $("rows").classList.toggle("values-only", p === "values"); scheduleRefresh(); });
window.addEventListener("ez-layout", scheduleRefresh); // fired by compact.js when sections appear/disappear
$("fixed").addEventListener("change", (e) => { st.fixed = e.target.checked; });
$("clear-recent").addEventListener("click", () => { st.recent = []; saveList("ez.recent", []); renderRecent(); });

const hexInput = $("hex");
hexInput.addEventListener("input", () => hexInput.classList.toggle("bad", !parseHex(hexInput.value)));
hexInput.addEventListener("keydown", (e) => { if (e.key === "Enter") hexInput.blur(); });
hexInput.addEventListener("blur", () => {
  const rgb = parseHex(hexInput.value);
  if (rgb) { setRgb(rgb, "ui"); pushToCsp(toHex(rgb), true); commitRecent(); }
  scheduleRefresh();
});
const copy = (text, msg) => navigator.clipboard?.writeText(text).then(() => toast(msg)).catch(() => toast("Copy failed"));
$("copy-hex").addEventListener("click", () => copy(toHex(st.rgb).toUpperCase(), "HEX copied"));
$("act-copy").addEventListener("click", () => copy(describe(st.rgb).rgb.join(", "), "RGB copied"));
$("act-save").addEventListener("click", addQuick);
const pull = () => invoke("get_csp_color").then((c) => { if (!c) toast("Not connected to CSP"); }).catch(() => toast("Not connected to CSP"));
$("act-pull").addEventListener("click", pull);
$("btn-pull").addEventListener("click", pull);
$("btn-link").addEventListener("click", () => invoke("open_status_settings"));
$("btn-min").addEventListener("click", () => win?.minimize());
$("btn-max").addEventListener("click", () => win?.toggleMaximize());
$("btn-close").addEventListener("click", () => win?.hide());
for (const b of document.querySelectorAll("[data-nav]")) {
  b.addEventListener("click", () => {
    const n = b.dataset.nav;
    if (n === "about") toast("EZ PICKER — a color picker for Clip Studio Paint");
    else if (n !== "picker") toast("Coming in the next update");
  });
}

function setConn(connected) {
  const el = $("conn");
  el.textContent = connected ? "Connected to CSP" : "Waiting for CSP";
  el.classList.toggle("ok", connected);
}

// ---------- boot ----------
initCompact({ win, invoke, T });
enablePenDrag(win);
initSettingsPanel({ invoke, listen });
buildRows();
renderRecent();
renderQuick();
st.pk = pkFromRgb();
refresh();

listen("color-update", (evt) => {
  if (drag || performance.now() - lastSend < 900) return; // ignore our own echo
  const { r, g, b } = evt.payload;
  const rgb = [r / 255, g / 255, b / 255];
  if (toHex(rgb) === toHex(st.rgb)) return; // nothing changed
  setRgb(rgb, "csp");
});
listen("connection-status", (evt) => {
  const ok = evt.payload?.status === "connected";
  setConn(ok);
  if (ok) invoke("get_csp_color").catch(() => {});
});
invoke("connection_status").then((s) => { setConn(s === "connected"); if (s === "connected") pull(); }).catch(() => {});
