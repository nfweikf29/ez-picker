import test from "node:test";
import assert from "node:assert/strict";
import {
  parseHex, toHex, rgbToCmyk, cmykToRgb, describe, fromLch, setChannel, moveKeepingLightness,
} from "../src/ez/color-convert.js";

const close = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("parseHex accepts #rgb, rgb, #rrggbb and rejects junk", () => {
  assert.deepEqual(parseHex("#fff"), [1, 1, 1]);
  assert.deepEqual(parseHex("000000"), [0, 0, 0]);
  assert.equal(parseHex("#12"), null);
  assert.equal(parseHex("zzzzzz"), null);
  assert.equal(parseHex(null), null);
});

test("CMYK known values and round trip", () => {
  assert.deepEqual(rgbToCmyk(0, 0, 0), [0, 0, 0, 1]);
  assert.deepEqual(rgbToCmyk(1, 1, 1), [0, 0, 0, 0]);
  const [c, m, y, k] = rgbToCmyk(1, 0, 0);
  assert.deepEqual([c, m, y, k], [0, 1, 1, 0]);
  const rgb = [0.3, 0.6, 0.8];
  const back = cmykToRgb(...rgbToCmyk(...rgb));
  rgb.forEach((v, i) => close(v, back[i], 1e-9));
});

test("describe matches the mockup color #8E56D2", () => {
  const d = describe(parseHex("#8E56D2"));
  assert.equal(d.hex, "#8e56d2");
  assert.deepEqual(d.rgb, [142, 86, 210]);
  close(d.hsv.h, 267.1, 0.2);
  close(d.cmyk.c, 32.4, 0.5);
  close(d.cmyk.m, 59.0, 0.5);
  assert.equal(Math.round(d.cmyk.y), 0);
});

test("setChannel rgb/cmyk/hsv/hls/lch change only what they should", () => {
  const base = parseHex("#8E56D2");
  assert.equal(describe(setChannel(base, "rgb", "r", 255)).rgb[0], 255);
  assert.equal(describe(setChannel(base, "rgb", "g", 86)).rgb[1], 86);
  close(describe(setChannel(base, "cmyk", "k", 0)).cmyk.k, 0, 1e-6);
  close(describe(setChannel(base, "hsv", "v", 50)).hsv.v, 50, 0.2);
  close(describe(setChannel(base, "hls", "l", 30)).hls.l, 30, 0.3);
  close(describe(setChannel(base, "lch", "l", 40)).lch.l, 40, 0.3);
  assert.throws(() => setChannel(base, "nope", "x", 1));
});

test("fromLch clamps out-of-gamut chroma but keeps lightness", () => {
  const rgb = fromLch({ l: 50, c: 100, h: 142 });
  rgb.forEach((v) => assert.ok(v >= 0 && v <= 1));
  close(describe(rgb).lch.l, 50, 0.5);
});

test("moveKeepingLightness holds OKLCH L across hue/chroma moves", () => {
  const base = parseHex("#8E56D2");
  const L0 = describe(base).lch.l;
  for (const h of [0, 60, 120, 200, 300]) {
    for (const c of [10, 40, 80]) {
      const moved = moveKeepingLightness(base, { h, c });
      close(describe(moved).lch.l, L0, 0.6);
    }
  }
});

test("toHex clamps and gray has zero chroma hue", () => {
  assert.equal(toHex([2, -1, 0.5]), "#ff0080");
  assert.equal(describe([0.5, 0.5, 0.5]).lch.h, 0);
});

test("remembered hue survives passing through gray", () => {
  const gray = [0.5, 0.5, 0.5];
  assert.equal(describe(gray, { lch: 200, hsv: 120, hls: 33 }).lch.h, 200);
  assert.equal(describe(gray, { lch: 200, hsv: 120, hls: 33 }).hsv.h, 120);
  assert.equal(describe(gray, { lch: 200, hsv: 120, hls: 33 }).hls.h, 33);
  const back = setChannel(gray, "lch", "c", 50, { lch: 200 });
  close(describe(back).lch.h, 200, 1);
  const hsvBack = setChannel(gray, "hsv", "s", 100, { hsv: 120 });
  close(describe(hsvBack).hsv.h, 120, 1);
});
