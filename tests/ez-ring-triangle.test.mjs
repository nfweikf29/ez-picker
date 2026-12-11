import test from "node:test";
import assert from "node:assert/strict";
import { effectiveModel, hueKey, pkFromRgb, pkToRgb } from "../src/ez/model.js";
import { triGeo, maxChroma, hitRingTri, triPointToAB, triABToPoint, triColorAt } from "../src/ez/ring-triangle.js";
import { geometry } from "../src/ez/picker-math.js";
import { describe, parseHex } from "../src/ez/color-convert.js";

const S = 360;
const close = (a, b, eps = 0.05) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("effective model: native = HSV for square/circle, HLS for triangle; OKLCH overrides", () => {
  assert.equal(effectiveModel("native", "square"), "hsv");
  assert.equal(effectiveModel("native", "circle"), "hsv");
  assert.equal(effectiveModel("native", "triangle"), "hls");
  for (const s of ["square", "circle", "triangle"]) assert.equal(effectiveModel("oklch", s), "oklch");
  assert.equal(hueKey("oklch"), "lch");
  assert.equal(hueKey("hls"), "hls");
});

test("pk <-> rgb round-trips for every model", () => {
  const rgb = parseHex("#8E56D2");
  for (const model of ["oklch", "hsv", "hls"]) {
    const hues = { lch: 0, hsv: 0, hls: 0 };
    const back = pkToRgb(model, pkFromRgb(model, rgb, hues));
    rgb.forEach((v, i) => close(v, back[i], 0.01));
  }
});

test("CSP's HLS example (H15 L81 S89) maps to the same color as the HLS pk", () => {
  const rgb = pkToRgb("hls", { h: 15, a: 89, b: 81 });
  const d = describe(rgb);
  close(d.hls.h, 15, 0.6); close(d.hls.l, 81, 0.6); close(d.hls.s, 89, 0.6);
});

test("triangle points round-trip for each model", () => {
  for (const model of ["hls", "hsv", "oklch"]) {
    const pks = model === "oklch"
      ? [{ h: 30, a: 25, b: 70 }, { h: 200, a: 15, b: 40 }, { h: 300, a: 30, b: 55 }] // reachable colors
      : [{ h: 30, a: 60, b: 70 }, { h: 200, a: 30, b: 40 }, { h: 300, a: 80, b: 55 }];
    for (const pk of pks) {
      const p = triABToPoint(model, S, pk);
      const back = triPointToAB(model, S, p.x, p.y, pk, false);
      close(back.a, pk.a, model === "oklch" ? 0.5 : 0.2);
      close(back.b, pk.b, 0.2);
    }
  }
});

test("triangle corners: top-left white, bottom-left black, tip is the pure hue (HLS)", () => {
  const t = triGeo(S);
  assert.deepEqual(triColorAt("hls", 120, 0, 0).map((v) => Math.round(v * 255)), [255, 255, 255]);
  assert.deepEqual(triColorAt("hls", 120, 0, 1).map((v) => Math.round(v * 255)), [0, 0, 0]);
  assert.deepEqual(triColorAt("hls", 120, 1, 0.5).map((v) => Math.round(v * 255)), [0, 255, 0]);
  assert.deepEqual(triColorAt("hsv", 0, 1, 0.5).map((v) => Math.round(v * 255)), [255, 0, 0]);
  assert.ok(t.x0 > 0 && t.y0 > 0 && t.x0 + t.w < S);
});

test("fixed lightness keeps b while moving the pointer anywhere", () => {
  const pk = { h: 100, a: 50, b: 62 };
  for (const model of ["hls", "hsv", "oklch"]) {
    const t = triGeo(S);
    const r = triPointToAB(model, S, t.x0 + t.w * 0.6, t.y0 + t.h * 0.9, pk, true);
    close(r.b, 62, 1e-6);
  }
});

test("hit testing: ring, triangle, outside", () => {
  const g = geometry(S), t = triGeo(S);
  assert.equal(hitRingTri(S, g.cx + (g.R + g.r) / 2, g.cy), "ring");
  assert.equal(hitRingTri(S, t.x0 + t.w * 0.3, t.y0 + t.h * 0.5), "tri");
  assert.equal(hitRingTri(S, 2, 2), null);
});

test("maxChroma is in gamut and bigger for vivid mid-lightness than near white", () => {
  assert.equal(maxChroma(0, 100), 0);
  assert.ok(maxChroma(0.6, 30) > maxChroma(0.97, 30));
  assert.ok(maxChroma(0.6, 30) <= 0.4);
});

import { rgb2oklch, oklch2rgb } from "../src/oklch.js";
test("RGB -> OKLCH -> RGB is an exact round trip (regression: wrong matrix row)", () => {
  for (const hex of ["#8E56D2", "#3AA0E8", "#ff8800", "#10b981", "#c0364f", "#777777"]) {
    const rgb = parseHex(hex);
    const back = oklch2rgb(...rgb2oklch(...rgb));
    rgb.forEach((v, i) => close(v, back[i], 0.002));
  }
});
