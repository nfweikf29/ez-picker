import test from "node:test";
import assert from "node:assert/strict";
import {
  geometry, hitCircle, ringHue, hueToRing, squareToAB, abToSquare, triToHA, haToTri, insideTriangle,
} from "../src/ez/picker-math.js";

const S = 360;
const close = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("ring hue round-trips at several angles", () => {
  for (const h of [0, 45, 90, 180, 270, 359]) {
    const p = hueToRing(S, h);
    close(ringHue(S, p.x, p.y), h, 0.01);
  }
});

test("hue 0 is right of center, 90 is above", () => {
  const g = geometry(S);
  assert.ok(hueToRing(S, 0).x > g.cx);
  assert.ok(hueToRing(S, 90).y < g.cy);
});

test("square maps corners and round-trips", () => {
  const tl = abToSquare(S, 0, 100), br = abToSquare(S, 100, 0);
  assert.ok(tl.x < br.x && tl.y < br.y);
  const p = abToSquare(S, 30, 70);
  const ab = squareToAB(S, p.x, p.y);
  close(ab.a, 30); close(ab.b, 70);
  assert.deepEqual(squareToAB(S, -50, -50), { a: 0, b: 100 });
  assert.deepEqual(squareToAB(S, 999, 999), { a: 100, b: 0 });
});

test("hit testing picks ring, square, or nothing", () => {
  const g = geometry(S);
  assert.equal(hitCircle(S, g.cx, g.cy), "square");
  assert.equal(hitCircle(S, g.cx + (g.R + g.r) / 2, g.cy), "ring");
  assert.equal(hitCircle(S, 2, 2), null);
});

test("triangle round-trips and apex is gray", () => {
  for (const [h, a] of [[0, 50], [180, 80], [300, 20], [90, 100]]) {
    const p = haToTri(S, h, a);
    const back = triToHA(S, p.x, p.y);
    close(back.h, h, 0.01); close(back.a, a, 0.01);
    assert.ok(insideTriangle(S, p.x, p.y));
  }
  close(triToHA(S, geometry(S).cx, geometry(S).triTop).a, 0);
  assert.equal(insideTriangle(S, 5, 5), false);
  assert.equal(triToHA(S, -999, 9999).h, 0);
});

import { pushRecent } from "../src/ez/store.js";
test("pushRecent dedupes, lowercases, caps length", () => {
  assert.deepEqual(pushRecent(["#111111", "#222222"], "#222222"), ["#222222", "#111111"]);
  assert.deepEqual(pushRecent([], "#ABCDEF"), ["#abcdef"]);
  const big = Array.from({ length: 30 }, (_, i) => `#${String(i).padStart(6, "0")}`);
  assert.equal(pushRecent(big, "#ffffff").length, 24);
});

import { loadObject, saveObject } from "../src/ez/store.js";
test("object storage falls back to {} when localStorage is unavailable", () => {
  assert.deepEqual(loadObject("ez.nothing"), {});
  assert.doesNotThrow(() => saveObject("ez.nothing", { a: 1 }));
});

import { discMax, hitDisc, discToHA, haToDisc } from "../src/ez/picker-math.js";
test("disc maps angle to hue and radius to chroma, round-trips", () => {
  for (const [h, a] of [[0, 35], [90, 70], [200, 10], [300, 55]]) {
    const p = haToDisc(360, h, a, 70);
    const back = discToHA(360, p.x, p.y, 70);
    assert.ok(Math.abs(back.h - h) < 0.01 && Math.abs(back.a - a) < 0.01);
  }
  assert.equal(discMax("hsv"), 100);
  assert.equal(discMax("oklch"), 70);
  assert.equal(hitDisc(360, 180, 180), true);
  assert.equal(hitDisc(360, 2, 2), false);
  assert.ok(discToHA(360, 9999, 180, 70).a === 70);
});
