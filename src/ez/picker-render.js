// Canvas drawing for the EZ PICKER circle (ring + square) and triangle shapes.
import { oklch2rgb, gamutClamp } from "../oklch.js";
import { hsv2rgb, hsl2rgb } from "../color-models.js";
import { CHROMA_100 } from "./color-convert.js";
import { geometry, hueToRing, abToSquare, haToTri, haToDisc, discMax } from "./picker-math.js";
import { glBase } from "./picker-gl.js";
import { triGeo, triColorAt, triABToPoint, triWidthAt } from "./ring-triangle.js";

const EPS = 0.002;
const inGamut = (r, g, b) =>
  r >= -EPS && r <= 1 + EPS && g >= -EPS && g <= 1 + EPS && b >= -EPS && b <= 1 + EPS;

// Color at picker coords. Out-of-gamut OKLCH points show the nearest in-gamut
// color (same lightness and hue, reduced chroma) so the whole area is filled.
export function colorAt(model, h, a, b) {
  if (model === "hsv") return hsv2rgb(h / 360, a / 100, b / 100);
  if (model === "hls") return hsl2rgb(h / 360, a / 100, b / 100);
  const L = b / 100, C = (a / 100) * CHROMA_100;
  const [r, g, bl] = oklch2rgb(L, C, h);
  return inGamut(r, g, bl) ? [r, g, bl] : gamutClamp(L, C, h);
}

function ringColor(model, h) {
  if (model === "hsv" || model === "hls") return hsv2rgb(h / 360, 1, 1);
  return gamutClamp(0.74, 0.17, h);
}

const to8 = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
const ringCache = new Map();

function ringLayer(model, S) {
  const key = `${model}:${S}`;
  if (ringCache.has(key)) return ringCache.get(key);
  const g = geometry(S);
  const layer = document.createElement("canvas");
  layer.width = layer.height = S;
  const ctx = layer.getContext("2d");
  const img = ctx.createImageData(S, S);
  const hueRGB = [];
  for (let i = 0; i < 360; i++) hueRGB.push(ringColor(model, i));
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = x + 0.5 - g.cx, dy = y + 0.5 - g.cy;
      const d = Math.hypot(dx, dy);
      const alpha = Math.min(1, g.R - d + 0.5, d - g.r + 0.5);
      if (alpha <= 0) continue;
      let h = (Math.atan2(-dy, dx) * 180) / Math.PI;
      if (h < 0) h += 360;
      const c = hueRGB[Math.min(359, Math.floor(h))];
      const i = (y * S + x) * 4;
      img.data[i] = to8(c[0]); img.data[i + 1] = to8(c[1]); img.data[i + 2] = to8(c[2]);
      img.data[i + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  ringCache.set(key, layer);
  return layer;
}

function marker(ctx, x, y, radius, fill) {
  ctx.beginPath();
  ctx.arc(x, y, radius + 1.5, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(0,0,0,0.55)";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2;
  ctx.stroke();
}

// p = { model: "oklch"|"hsv", shape: "circle"|"triangle", h, a, b, markerRGB: [r,g,b] 0-1 }
function rgbCss(c) { return `rgb(${to8(c[0])},${to8(c[1])},${to8(c[2])})`; }

// Markers only (used on top of the GPU-drawn base layer).
function drawMarkers(ctx, S, p) {
  const css = rgbCss(p.markerRGB);
  if (p.shape === "disc") {
    const dp = haToDisc(S, p.h, p.a, discMax(p.model));
    marker(ctx, dp.x, dp.y, 9, css);
  } else if (p.shape === "ringtri") {
    const rp = hueToRing(S, p.h);
    marker(ctx, rp.x, rp.y, 9, rgbCss(ringColor(p.model, p.h)));
    const tp = triABToPoint(p.model, S, p);
    marker(ctx, tp.x, tp.y, 8, css);
  } else if (p.shape === "circle") {
    const rp = hueToRing(S, p.h);
    marker(ctx, rp.x, rp.y, 9, rgbCss(ringColor(p.model, p.h)));
    const sp = abToSquare(S, p.a, p.b);
    marker(ctx, sp.x, sp.y, 8, css);
  } else {
    const tp = haToTri(S, p.h, p.a);
    marker(ctx, tp.x, tp.y, 9, css);
  }
}

export function drawPicker(canvas, p) {
  const S = canvas.width;
  const ctx = canvas.getContext("2d");
  const base = glBase(S, { model: p.model, shape: p.shape, h: p.h, b: p.b, maxA: discMax(p.model) });
  if (base) {
    ctx.clearRect(0, 0, S, S);
    ctx.drawImage(base, 0, 0);
    drawMarkers(ctx, S, p);
    return;
  }
  ctx.clearRect(0, 0, S, S);
  const g = geometry(S);
  const css = `rgb(${to8(p.markerRGB[0])},${to8(p.markerRGB[1])},${to8(p.markerRGB[2])})`;

  if (p.shape === "disc") {
    const maxA = discMax(p.model);
    const img = ctx.createImageData(S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const dx = x + 0.5 - g.cx, dy = y + 0.5 - g.cy;
        const d = Math.hypot(dx, dy);
        const alpha = Math.min(1, g.R - d + 0.5);
        if (alpha <= 0) continue;
        let h = (Math.atan2(-dy, dx) * 180) / Math.PI;
        if (h < 0) h += 360;
        const c = colorAt(p.model, h, Math.min(1, d / g.R) * maxA, p.b);
        const i = (y * S + x) * 4;
        img.data[i] = to8(c[0]); img.data[i + 1] = to8(c[1]); img.data[i + 2] = to8(c[2]);
        img.data[i + 3] = Math.round(alpha * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    const dp = haToDisc(S, p.h, p.a, maxA);
    marker(ctx, dp.x, dp.y, 9, css);
  } else if (p.shape === "circle") {
    ctx.drawImage(ringLayer(p.model, S), 0, 0);
    const n = Math.round(g.half * 2);
    const x0 = Math.round(g.cx - g.half), y0 = Math.round(g.cy - g.half);
    const img = ctx.createImageData(n, n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const c = colorAt(p.model, p.h, (x / (n - 1)) * 100, (1 - y / (n - 1)) * 100);
        if (!c) continue;
        const i = (y * n + x) * 4;
        img.data[i] = to8(c[0]); img.data[i + 1] = to8(c[1]); img.data[i + 2] = to8(c[2]);
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, x0, y0);
    const rp = hueToRing(S, p.h);
    marker(ctx, rp.x, rp.y, 9, `rgb(${to8(ringColor(p.model, p.h)[0])},${to8(ringColor(p.model, p.h)[1])},${to8(ringColor(p.model, p.h)[2])})`);
    const sp = abToSquare(S, p.a, p.b);
    marker(ctx, sp.x, sp.y, 8, css);
  } else if (p.shape === "ringtri") {
    ctx.drawImage(ringLayer(p.model, S), 0, 0);
    const t = triGeo(S);
    const img = ctx.createImageData(S, S);
    for (let y = Math.floor(t.y0); y <= Math.ceil(t.y0 + t.h); y++) {
      const ty = (y + 0.5 - t.y0) / t.h;
      if (ty < 0 || ty > 1) continue;
      const w = triWidthAt(ty);
      for (let x = Math.floor(t.x0); x <= Math.ceil(t.x0 + t.w * w); x++) {
        const tx = (x + 0.5 - t.x0) / t.w;
        if (tx < 0 || tx > w) continue;
        const c = triColorAt(p.model, p.h, tx, ty);
        const i = (y * S + x) * 4;
        img.data[i] = to8(c[0]); img.data[i + 1] = to8(c[1]); img.data[i + 2] = to8(c[2]); img.data[i + 3] = 255;
      }
    }
    // putImageData would erase the ring; composite through a temporary canvas instead
    const tmp = document.createElement("canvas");
    tmp.width = tmp.height = S;
    tmp.getContext("2d").putImageData(img, 0, 0);
    ctx.drawImage(tmp, 0, 0);
    drawMarkers(ctx, S, p);
  } else {
    const img = ctx.createImageData(S, S);
    const y0 = Math.floor(g.triTop), y1 = Math.ceil(g.triBase);
    for (let y = y0; y <= y1; y++) {
      const t = (y + 0.5 - g.triTop) / (g.triBase - g.triTop);
      if (t < 0 || t > 1) continue;
      const w = t * g.triHalf;
      const xa = Math.floor(g.cx - w), xb = Math.ceil(g.cx + w);
      for (let x = xa; x <= xb; x++) {
        const u = w < 1e-6 ? 0 : Math.max(-1, Math.min(1, (x + 0.5 - g.cx) / w));
        const c = colorAt(p.model, ((u + 1) / 2) * 360, t * 100, p.b);
        if (!c) continue;
        const i = (y * S + x) * 4;
        img.data[i] = to8(c[0]); img.data[i + 1] = to8(c[1]); img.data[i + 2] = to8(c[2]);
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tp = haToTri(S, p.h, p.a);
    marker(ctx, tp.x, tp.y, 9, css);
  }
}
