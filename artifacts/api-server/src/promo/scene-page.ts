/**
 * The page that draws one scene. Every frame is a pure function of time: the page defines window.seek(t) and sets
 * every style for second t. There are no CSS animations, timers or animation frames, so a render is repeatable,
 * can restart anywhere, and any scene can be rendered alone. The renderer replaces the SPEC placeholder with the
 * scene's data, opens the page in headless Chrome, calls seek(i / 30) for each frame and photographs it.
 *
 * This is browser code kept as text. It must not contain backticks or dollar-brace sequences.
 */
export const SPEC_PLACEHOLDER = '/*SPEC*/null';
export const FONTS_PLACEHOLDER = '/*FONTS*/';

export const SCENE_PAGE = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  /*FONTS*/
  html, body { margin: 0; padding: 0; background: #000; overflow: hidden; }
  * { box-sizing: border-box; }
  #stage { position: relative; overflow: hidden; font-family: "Promo Display", "Inter Display", "Inter", "Noto Sans Arabic", "Noto Sans", system-ui, sans-serif; color: var(--ink); -webkit-font-smoothing: antialiased; text-rendering: geometricPrecision; }
  .abs { position: absolute; left: 0; top: 0; }
  .bg { position: absolute; inset: 0; }
  .glow { position: absolute; left: 0; top: 0; border-radius: 50%; will-change: transform; }
  .tag { position: absolute; display: flex; align-items: center; gap: 14px; font-size: 20px; font-weight: 600; letter-spacing: 0.22em; text-transform: uppercase; white-space: nowrap; }
  .tag b { color: var(--accent); font-weight: 700; }
  .tag i { display: block; width: 34px; height: 2px; background: var(--accent); opacity: .8; }
  .win { position: absolute; border-radius: 18px; overflow: hidden; background: #fff; transform-origin: 50% 60%; will-change: transform, opacity; }
  .bar { position: absolute; left: 0; top: 0; right: 0; height: 44px; display: flex; align-items: center; gap: 8px; padding: 0 18px; background: #f1f1f3; border-bottom: 1px solid rgba(0,0,0,.08); }
  .bar u { display: block; width: 12px; height: 12px; border-radius: 50%; background: #d8d8dd; }
  .bar span { margin-left: 18px; height: 26px; line-height: 26px; padding: 0 16px; border-radius: 13px; background: #fff; color: #5b5b66; font-size: 13.5px; font-weight: 500; max-width: 60%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .view { position: absolute; left: 0; right: 0; top: 44px; bottom: 0; overflow: hidden; background: #fff; }
  .layer { position: absolute; left: 0; top: 0; transform-origin: 0 0; will-change: transform, opacity; display: block; }
  .ring { position: absolute; left: 0; top: 0; border: 4px solid var(--accent); border-radius: 16px; will-change: transform, opacity; }
  .cursor { position: absolute; left: 0; top: 0; width: 34px; height: 34px; will-change: transform, opacity; }
  .ripple { position: absolute; left: 0; top: 0; width: 80px; height: 80px; margin: -40px 0 0 -40px; border-radius: 50%; border: 3px solid var(--accent); will-change: transform, opacity; }
  .chip { position: absolute; display: inline-flex; align-items: center; gap: 12px; height: 50px; padding: 0 24px 0 20px; border-radius: 25px; font-size: 22px; font-weight: 600; white-space: nowrap; will-change: transform, opacity; }
  .chip:before { content: ""; width: 10px; height: 10px; border-radius: 50%; background: var(--accent); }
  .light .chip { background: rgba(255,255,255,.82); color: var(--ink); box-shadow: 0 10px 30px -12px rgba(0,0,0,.25), inset 0 0 0 1px rgba(0,0,0,.05); }
  .dark .chip { background: rgba(14,10,14,.72); color: #fff; box-shadow: 0 10px 30px -12px rgba(0,0,0,.6), inset 0 0 0 1px rgba(255,255,255,.12); }
  .title { position: absolute; font-weight: 600; letter-spacing: -0.025em; line-height: 1.02; }
  .title span, .name span { display: inline-block; white-space: pre; will-change: transform, opacity; }
  .serif { font-family: "Promo Serif", "Crimson Text", "Lora", Georgia, serif; font-style: italic; font-weight: 400; letter-spacing: -0.005em; }
  .center { position: absolute; left: 0; right: 0; text-align: center; }
  .plate { position: absolute; border-radius: 28px; display: flex; align-items: center; justify-content: center; will-change: transform, opacity; }
  .plate img { display: block; }
  .name { font-weight: 600; letter-spacing: -0.03em; line-height: 1; white-space: nowrap; }
  .rule { position: absolute; height: 2px; background: var(--accent); transform-origin: 50% 50%; }
  .pill { position: absolute; display: inline-flex; align-items: center; height: 64px; padding: 0 34px; border-radius: 32px; font-size: 28px; font-weight: 600; letter-spacing: 0.01em; white-space: nowrap; background: var(--accent); color: #fff; will-change: transform, opacity; }
  .phone { position: absolute; border-radius: 58px; background: #101014; box-shadow: 0 60px 120px -30px rgba(0,0,0,.6), inset 0 0 0 2px rgba(255,255,255,.14), inset 0 0 0 10px #1b1b22; will-change: transform, opacity; }
  .screen { position: absolute; overflow: hidden; background: #fff; border-radius: 46px; }
  .island { position: absolute; top: 12px; left: 50%; width: 104px; height: 30px; margin-left: -52px; border-radius: 16px; background: #0b0b0f; }
  .fcard { position: absolute; border-radius: 26px; padding: 30px 32px; will-change: transform, opacity; }
  .light .fcard { background: rgba(255,255,255,.86); box-shadow: 0 24px 60px -28px rgba(0,0,0,.3), inset 0 0 0 1px rgba(0,0,0,.05); }
  .dark .fcard { background: rgba(255,255,255,.07); box-shadow: 0 24px 60px -28px rgba(0,0,0,.7), inset 0 0 0 1px rgba(255,255,255,.12); }
  .fcard b { display: block; font-weight: 700; letter-spacing: 0.14em; font-size: 17px; color: var(--accent); filter: brightness(.82) saturate(1.2); }
  .dark .fcard b { filter: none; }
  .fcard h4 { margin: 16px 0 12px; font-size: 46px; line-height: 1.08; font-weight: 600; letter-spacing: -0.02em; }
  .fcard p { margin: 0; font-size: 28px; line-height: 1.32; opacity: .72; font-weight: 500; }
  /* What each look changes besides its background: the corners, the type and the labels. */
  .look-editorial .win, .look-editorial .chip, .look-editorial .fcard, .look-editorial .pill { border-radius: 3px; }
  .look-editorial .title, .look-editorial .name { font-family: "Promo Serif", "Crimson Text", "Lora", "Noto Naskh Arabic", Georgia, serif; font-style: italic; font-weight: 400; letter-spacing: -0.012em; }
  .look-editorial .tag { letter-spacing: 0.32em; }
  .look-pop .win { border-radius: 30px; }
  .look-pop .title, .look-pop .name { font-weight: 700; letter-spacing: -0.045em; }
  .look-pop .chip { border-radius: 14px; box-shadow: 5px 6px 0 var(--ink) !important; background: #fff !important; color: #111 !important; }
  .look-pop .fcard { border-radius: 30px; background: #fff !important; color: #111; box-shadow: 9px 10px 0 var(--ink) !important; }
  .look-pop.dark .fcard, .look-pop.dark .chip { box-shadow: 9px 10px 0 rgba(0,0,0,.55) !important; }
  .look-night .win { border-radius: 12px; }
  .look-night .title, .look-night .name { text-shadow: 0 0 28px var(--accent); }
  .look-night .tag { letter-spacing: 0.3em; }
  .look-night .chip { border-radius: 8px; box-shadow: inset 0 0 0 1px var(--accent), 0 0 30px -6px var(--accent) !important; }
  .look-night .fcard { border-radius: 12px; box-shadow: inset 0 0 0 1px var(--accent), 0 0 50px -18px var(--accent) !important; }
  .look-luxe .win, .look-luxe .fcard { border-radius: 5px; }
  .look-luxe .title, .look-luxe .name { font-family: "Promo Serif", "Crimson Text", "Lora", "Noto Naskh Arabic", Georgia, serif; font-style: italic; font-weight: 400; letter-spacing: 0; }
  .look-luxe .tag { letter-spacing: 0.44em; font-size: 17px; }
  .look-luxe .chip { border-radius: 2px; font-weight: 500; letter-spacing: 0.04em; }
  .look-luxe .pill { border-radius: 2px; letter-spacing: 0.12em; }
  .look-blueprint .win, .look-blueprint .chip, .look-blueprint .fcard, .look-blueprint .pill, .look-blueprint .ring { border-radius: 2px; }
  .look-blueprint .tag { font-family: ui-monospace, "DejaVu Sans Mono", "Liberation Mono", monospace; letter-spacing: 0.16em; }
  .look-blueprint .fcard { box-shadow: inset 0 0 0 1.5px var(--accent) !important; background: rgba(255,255,255,.04) !important; }
  .subs { position: absolute; font-weight: 600; text-align: center; will-change: opacity; }
  .subs span { display: inline-block; white-space: pre; }
  .wash { position: absolute; inset: 0; opacity: 0; }
  .vignette { position: absolute; inset: 0; background: radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(0,0,0,.26) 100%); }
  .light .vignette { background: radial-gradient(ellipse at center, rgba(0,0,0,0) 60%, rgba(0,0,0,.10) 100%); }
</style>
</head>
<body>
<div id="stage"></div>
<script>window.SPEC = /*SPEC*/null;</script>
<script>
(function () {
  "use strict";
  var S = window.SPEC, sc = S.scene, W = S.frame.width, H = S.frame.height, V = !!S.vertical, world = S.world;
  var D = sc.duration, beats = sc.beats || [0], voiceAt = sc.voiceAt || 0;
  var stage = document.getElementById("stage");
  stage.style.width = W + "px"; stage.style.height = H + "px";
  var look = S.look || "studio", seed = S.seed || 0;
  stage.className = world.mode + " look-" + look;
  stage.style.setProperty("--ink", world.ink);
  stage.style.setProperty("--accent", world.accent);

  function clamp(x, a, b) { return Math.min(b === undefined ? 1 : b, Math.max(a === undefined ? 0 : a, x)); }
  var E = {
    lin: function (t) { return t; },
    out3: function (t) { return 1 - Math.pow(1 - t, 3); },
    out5: function (t) { return 1 - Math.pow(1 - t, 5); },
    in2: function (t) { return t * t; },
    io2: function (t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; },
    io3: function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; },
    back: function (t) { var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
  };
  function ramp(t, start, length, ease) { return (ease || E.out5)(clamp((t - start) / length)); }
  function T(k) { return k < beats.length ? voiceAt + beats[k] : D; }
  function el(tag, cls, parent, text) { var node = document.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; (parent || stage).appendChild(node); return node; }
  function rgba(hex, alpha) { var h = hex.replace("#", ""); return "rgba(" + parseInt(h.slice(0, 2), 16) + "," + parseInt(h.slice(2, 4), 16) + "," + parseInt(h.slice(4, 6), 16) + "," + alpha + ")"; }
  function place(node, x, y) { node.style.left = x + "px"; node.style.top = y + "px"; }
  function fit(node, maxWidth, size, min) { node.style.fontSize = size + "px"; while (size > min && node.scrollWidth > maxWidth) { size -= 2; node.style.fontSize = size + "px"; } return size; }
  function split(node, text, byWord) {
    var parts = byWord ? text.split(/(\s+)/) : Array.from(text), spans = [];
    node.textContent = ""; node.setAttribute("dir", "auto");
    for (var i = 0; i < parts.length; i++) { if (parts[i] === "") continue; var s = document.createElement("span"); s.textContent = parts[i]; node.appendChild(s); if (/\S/.test(parts[i])) spans.push(s); }
    return spans;
  }
  function rise(spans, start, stagger, distance) {
    hook(function (t) {
      for (var i = 0; i < spans.length; i++) {
        var p = ramp(t, start + i * stagger, 0.7);
        spans[i].style.opacity = p;
        spans[i].style.transform = "translate3d(0," + ((1 - p) * distance) + "px,0)";
        spans[i].style.filter = p < 1 ? "blur(" + ((1 - p) * 8).toFixed(2) + "px)" : "none";
      }
    });
  }
  var hooks = [];
  function hook(fn) { hooks.push(fn); }
  window.seek = function (t) { for (var i = 0; i < hooks.length; i++) hooks[i](t); };

  /* ---------- background: one world, drawn the way the film's look asks ---------- */
  var bg = el("div", "bg");
  bg.style.background = "linear-gradient(135deg," + world.from + "," + world.to + ")";
  // The same film never opens twice the same way: the seed mirrors the composition and shifts every drift.
  var flip = seed % 2 === 1, phase = (seed % 7) * 0.9;
  function gx(x) { return flip ? 1 - x : x; }
  function softGlows(list) {
    list.forEach(function (g, i) {
      var size = g.size * Math.max(W, H) * 1.5, node = el("div", "glow", bg);
      node.style.width = size + "px"; node.style.height = size + "px";
      node.style.background = "radial-gradient(circle closest-side," + rgba(g.color, g.opacity) + " 0%," + rgba(g.color, g.opacity * 0.42) + " 46%," + rgba(g.color, 0) + " 100%)";
      hook(function (t) {
        var x = gx(g.x) * W + Math.sin(t * 0.4 + i * 2.1 + phase) * 120 - size / 2;
        var y = g.y * H + Math.cos(t * 0.33 + i * 1.3 + phase) * 110 - size / 2;
        node.style.transform = "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0)";
      });
    });
  }
  function line(x, y, w, h, color) { var n = el("div", "abs", bg); n.style.left = x + "px"; n.style.top = y + "px"; n.style.width = w + "px"; n.style.height = h + "px"; n.style.background = color; return n; }

  if (look === "editorial") {
    // A printed page: column rules, a hairline under the header, and the scene's number set huge and faint in serif.
    softGlows(world.glows);
    for (var c = 1; c < 6; c++) line(Math.round(W * c / 6), 0, 1, H, rgba(world.ink, 0.07));
    line(V ? 50 : 64, V ? 150 : 86, W - (V ? 100 : 128), 1.5, rgba(world.ink, 0.45));
    line(V ? 50 : 64, H - (V ? 120 : 62), W - (V ? 100 : 128), 1.5, rgba(world.ink, 0.2));
    var numeral = el("div", "abs serif", bg, (sc.tag && sc.tag[0]) || "");
    numeral.style.fontSize = Math.round(H * (V ? 0.42 : 0.78)) + "px"; numeral.style.lineHeight = "1"; numeral.style.color = rgba(world.ink, 0.055);
    numeral.style.left = (flip ? W * 0.04 : W * (V ? 0.5 : 0.68)) + "px"; numeral.style.top = (H * (V ? 0.6 : 0.2)) + "px";
    hook(function (t) { numeral.style.transform = "translate3d(" + (Math.sin(t * 0.25 + phase) * 26).toFixed(1) + "px," + (Math.cos(t * 0.2) * 14).toFixed(1) + "px,0)"; });
  } else if (look === "pop") {
    // Flat, loud shapes cut from the brand colors, turning slowly over a dotted ground.
    var dots = el("div", "bg", bg);
    dots.style.backgroundImage = "radial-gradient(" + rgba(world.ink, 0.13) + " 2.4px, transparent 3px)"; dots.style.backgroundSize = "38px 38px";
    hook(function (t) { dots.style.backgroundPosition = (t * 9 + phase * 10).toFixed(1) + "px " + (t * 6).toFixed(1) + "px"; });
    world.glows.forEach(function (g, i) {
      var size = g.size * Math.min(W, H) * 1.25, node = el("div", "abs", bg), kind = (i + seed) % 3;
      node.style.width = size + "px"; node.style.height = (kind === 2 ? size * 0.36 : size) + "px"; node.style.background = g.color; node.style.opacity = g.opacity;
      node.style.borderRadius = kind === 0 ? "50%" : kind === 1 ? "100% 0 0 0" : (size * 0.18) + "px";
      node.style.willChange = "transform";
      hook(function (t) {
        var x = gx(g.x) * W - size / 2 + Math.sin(t * 0.35 + i * 1.7 + phase) * 46, y = g.y * H - size / 2 + Math.cos(t * 0.3 + i) * 40;
        node.style.transform = "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0) rotate(" + ((kind === 0 ? 0 : (i % 2 ? -1 : 1) * (12 + t * 5)) + i * 20).toFixed(2) + "deg) scale(" + (1 + Math.sin(t * 0.8 + i * 2) * 0.04).toFixed(4) + ")";
      });
    });
  } else if (look === "night") {
    // A dark room with a lit floor: a glowing grid runs toward the viewer under a horizon of light.
    softGlows(world.glows);
    var floor = el("div", "abs", bg), cell = V ? 150 : 130, horizon = H * (V ? 0.66 : 0.6);
    floor.style.left = (-W) + "px"; floor.style.top = horizon + "px"; floor.style.width = (W * 3) + "px"; floor.style.height = (H * 1.4 + cell) + "px";
    floor.style.backgroundImage = "linear-gradient(" + rgba(world.accent, 0.5) + " 2px, transparent 2px), linear-gradient(90deg," + rgba(world.accent, 0.5) + " 2px, transparent 2px)";
    floor.style.backgroundSize = cell + "px " + cell + "px";
    floor.style.transformOrigin = "50% 0";
    // The floor is one painted sheet that slides (a transform, not a repaint), and it fades into the horizon under a
    // plain gradient instead of a mask: the same picture at about two thirds of the drawing time.
    floor.style.willChange = "transform";
    var tilt = "perspective(" + Math.round(H * 0.55) + "px) rotateX(66deg)";
    hook(function (t) { floor.style.transform = tilt + " translate3d(0," + (((t * 70 + phase * 30) % cell) - cell).toFixed(2) + "px,0)"; });
    var haze = el("div", "abs", bg);
    haze.style.left = "0"; haze.style.top = (horizon - 2) + "px"; haze.style.width = W + "px"; haze.style.height = Math.round(H * 0.16) + "px";
    haze.style.background = "linear-gradient(to bottom," + world.to + " 0%," + rgba(world.to, 0) + " 100%)";
    var glowLine = line(0, horizon - 2, W, 3, rgba(world.accent, 0.9));
    glowLine.style.boxShadow = "0 0 90px 26px " + rgba(world.accent, 0.4);
    hook(function (t) { glowLine.style.opacity = (0.78 + Math.sin(t * 1.3 + phase) * 0.14).toFixed(3); });
  } else if (look === "luxe") {
    // One slow light and a fine double frame: nothing else moves.
    softGlows(world.glows);
    [V ? 34 : 30, V ? 46 : 42].forEach(function (inset, i) {
      var frame = el("div", "abs", bg);
      frame.style.left = inset + "px"; frame.style.top = inset + "px"; frame.style.width = (W - inset * 2) + "px"; frame.style.height = (H - inset * 2) + "px";
      frame.style.border = "1px solid " + rgba(world.ink, i === 0 ? 0.3 : 0.1);
    });
  } else if (look === "blueprint") {
    // A drafting sheet: fine and coarse grid, crop marks in the corners and a live coordinate readout.
    softGlows(world.glows);
    var grid = el("div", "bg", bg);
    grid.style.backgroundImage = "linear-gradient(" + rgba(world.accent, 0.26) + " 1.5px, transparent 1.5px), linear-gradient(90deg," + rgba(world.accent, 0.26) + " 1.5px, transparent 1.5px), linear-gradient(" + rgba(world.accent, 0.1) + " 1px, transparent 1px), linear-gradient(90deg," + rgba(world.accent, 0.1) + " 1px, transparent 1px)";
    grid.style.backgroundSize = "120px 120px, 120px 120px, 24px 24px, 24px 24px";
    hook(function (t) { var d = (t * 7 + phase * 9).toFixed(2); grid.style.backgroundPosition = d + "px " + d + "px"; });
    var m = V ? 40 : 34, arm = 46, mark = rgba(world.accent, 0.85);
    [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]].forEach(function (c) {
      line(c[2] > 0 ? c[0] : c[0] - arm, c[1] - 1, arm, 2, mark); line(c[0] - 1, c[3] > 0 ? c[1] : c[1] - arm, 2, arm, mark);
    });
    var readout = el("div", "abs", bg);
    readout.style.right = (m + 14) + "px"; readout.style.bottom = (m + 12) + "px"; readout.style.left = "auto"; readout.style.top = "auto";
    readout.style.font = "500 17px ui-monospace, 'DejaVu Sans Mono', 'Liberation Mono', monospace"; readout.style.letterSpacing = "0.12em"; readout.style.color = rgba(world.accent, 0.8);
    hook(function (t) { var n = function (v) { return ("0000" + Math.floor(v)).slice(-4); }; readout.textContent = "X " + n(1200 + t * 37 + seed * 11) + "   Y " + n(640 + t * 23) + "   Z " + n(100 + t * 5); });
  } else {
    softGlows(world.glows);
  }

  /* ---------- the site's logo, small and sharp in the corner of every scene between the opening and the closing ---------- */
  function addMark() {
    var logo = S.brand.logo;
    if (!logo) return;
    var h = V ? 50 : 40, w = Math.min(V ? 250 : 210, logo.w * (h / logo.h));
    h = w * (logo.h / logo.w);
    var padX = 14, padY = 9, plate = el("div", "plate");
    plate.style.borderRadius = "12px"; plate.style.width = (w + padX * 2) + "px"; plate.style.height = (h + padY * 2) + "px";
    place(plate, W - (V ? 50 : 64) - w - padX * 2, V ? 78 : 20);
    plate.style.background = S.brand.logoBackground || "#ffffff";
    plate.style.boxShadow = "0 10px 30px -12px rgba(0,0,0,.45), 0 0 0 1px " + rgba(world.ink, 0.12);
    var img = el("img", "", plate); img.src = logo.img; img.style.width = w + "px"; img.style.height = h + "px";
    hook(function (t) { var p = ramp(t, 0.35, 0.6); plate.style.opacity = p; plate.style.transform = "translate3d(0," + ((1 - p) * -10).toFixed(2) + "px,0)"; });
  }

  function addTag() {
    addMark();
    if (!sc.tag) return;
    var tag = el("div", "tag");
    el("b", "", tag, sc.tag[0]); el("i", "", tag); el("span", "", tag, sc.tag[1]);
    place(tag, V ? 50 : 64, V ? 96 : 38);
    hook(function (t) { var p = ramp(t, 0.1, 0.7); tag.style.opacity = p * 0.92; tag.style.transform = "translate3d(" + ((1 - p) * -24) + "px,0,0)"; });
  }

  function addChip(centerX, top) {
    var list = sc.captions || [];
    // On a wide film without a voice the subtitles sit where the label would: the subtitles carry the words.
    if (list.length === 0 || (S.subtitles && !V)) return;
    var chip = el("div", "chip"), current = -1; chip.setAttribute("dir", "auto");
    hook(function (t) {
      var index = -1;
      for (var i = 0; i < list.length; i++) if (t >= list[i].from - 0.02 && t <= list[i].to + 0.02) index = i;
      if (index < 0) { chip.style.opacity = 0; return; }
      if (index !== current) { current = index; chip.lastChild && chip.lastChild.nodeType === 3 ? chip.lastChild.nodeValue = list[index].text : chip.appendChild(document.createTextNode(list[index].text)); }
      var a = ramp(t, list[index].from, 0.4), b = 1 - ramp(t, list[index].to - 0.22, 0.22, E.in2), p = Math.min(a, b);
      chip.style.opacity = p;
      chip.style.left = (centerX - chip.offsetWidth / 2) + "px"; chip.style.top = top + "px";
      chip.style.transform = "translate3d(0," + ((1 - a) * 18) + "px,0) scale(" + (0.96 + 0.04 * a) + ")";
    });
  }

  function addSubtitles() {
    if (!S.subtitles) return;
    var clauses = [].concat.apply([], sc.narration || []);
    if (clauses.length === 0) return;
    var box = el("div", "subs"), current = -1, spans = [];
    if (V) { box.style.left = "70px"; box.style.width = (W - 140) + "px"; box.style.top = "1506px"; box.style.fontSize = "46px"; box.style.lineHeight = "1.22"; box.style.letterSpacing = "-0.01em"; }
    else { box.style.left = "200px"; box.style.width = (W - 400) + "px"; box.style.top = "1004px"; box.style.fontSize = "32px"; box.style.lineHeight = "1.25"; box.style.fontWeight = "500"; }
    hook(function (t) {
      var index = -1;
      for (var k = 0; k < clauses.length; k++) if (t >= T(k) - 0.05) index = k;
      if (index < 0) { box.style.opacity = 0; return; }
      var start = T(index), end = index + 1 < clauses.length ? T(index + 1) : D - 0.15;
      if (index !== current) { current = index; spans = split(box, clauses[index], true); }
      box.style.opacity = Math.min(ramp(t, start - 0.05, 0.15, E.out3), 1 - ramp(t, end - 0.04, 0.12, E.in2));
      var said = clamp((t - start) / Math.max(0.4, (end - start) * 0.86)) * spans.length;
      for (var i = 0; i < spans.length; i++) spans[i].style.opacity = 0.5 + 0.5 * clamp(said - i + 0.6);
    });
  }

  /* ---------- tour: a browser window, real screenshots, a camera that never stops ---------- */
  function buildTour() {
    addTag();
    var R = V ? { x: 50, y: 430, w: 980, h: 960 } : { x: 120, y: 84, w: 1680, h: 880 };
    var viewW = R.w, viewH = R.h - 44, zoomBoost = V ? 1.25 : 1;
    if (V && sc.title) {
      var title = el("div", "title"); place(title, 50, 172); title.style.width = (W - 100) + "px"; title.style.fontSize = "100px";
      rise(split(title, sc.title, true), 0.15, 0.09, 46);
    }
    var win = el("div", "win"); place(win, R.x, R.y); win.style.width = R.w + "px"; win.style.height = R.h + "px";
    // The frame around the site belongs to the look: soft glass, a printed plate, a sticker, a lit panel, a drawing.
    var frames = {
      editorial: "16px 16px 0 " + rgba(world.accent, 0.92) + ", 0 0 0 1.5px " + rgba(world.ink, 0.85),
      pop: "0 0 0 5px " + world.ink + ", 16px 18px 0 5px " + world.ink,
      night: "0 0 0 1.5px " + rgba(world.accent, 0.95) + ", 0 0 90px " + rgba(world.accent, 0.42) + ", 0 40px 80px -20px rgba(0,0,0,.8)",
      luxe: "0 60px 110px -36px rgba(0,0,0,.62), 0 0 0 1px " + rgba(world.ink, 0.24),
      blueprint: "0 0 0 1.5px " + rgba(world.accent, 0.95) + ", 0 30px 70px -24px rgba(0,0,0,.55)"
    };
    win.style.boxShadow = frames[look] || (world.mode === "dark" ? "0 40px 80px -20px rgba(0,0,0,.7), 0 0 0 1px rgba(255,255,255,.16)" : "0 40px 80px -24px rgba(40,20,20,.34), 0 0 0 1px rgba(0,0,0,.06)");
    var bar = el("div", "bar", win); el("u", "", bar); el("u", "", bar); el("u", "", bar); el("span", "", bar, sc.url || "");
    var view = el("div", "view", win);
    var layers = (sc.layers || []).map(function (layer) {
      var img = el("img", "layer", view); img.src = layer.img; img.style.width = layer.srcW + "px"; img.style.height = layer.srcH + "px";
      return { data: layer, node: img, tx: 0, ty: 0, scale: 1 };
    });
    function camera(layer, t) {
      var keys = layer.data.camera, a = keys[0], b = keys[0], p = 0;
      for (var i = 0; i < keys.length - 1; i++) if (t >= keys[i].t) { a = keys[i]; b = keys[i + 1]; }
      if (t >= keys[keys.length - 1].t) { a = b = keys[keys.length - 1]; }
      if (b.t > a.t) p = E.io3(clamp((t - a.t) / (b.t - a.t)));
      var cx = a.cx + (b.cx - a.cx) * p, cy = a.cy + (b.cy - a.cy) * p + Math.sin(t * 0.55) * 7, zoom = (a.zoom + (b.zoom - a.zoom) * p) * (1 + 0.012 * Math.sin(t * 0.6 + 1));
      var scale = (viewW / layer.data.srcW) * zoom * zoomBoost;
      var tx = clamp(viewW / 2 - cx * scale, Math.min(0, viewW - layer.data.srcW * scale), 0);
      var ty = clamp(viewH / 2 - cy * scale, Math.min(0, viewH - layer.data.srcH * scale), 0);
      layer.tx = tx; layer.ty = ty; layer.scale = scale;
    }
    hook(function (t) {
      var e = ramp(t, 0.05, 0.95), float = Math.sin(t * 0.7) * 5;
      win.style.opacity = e;
      win.style.transform = "perspective(2400px) translate3d(0," + ((1 - e) * 70 + float).toFixed(2) + "px,0) rotateX(" + ((1 - e) * 9).toFixed(3) + "deg) rotateY(" + (Math.sin(t * 0.35) * 0.7).toFixed(3) + "deg) scale(" + (0.94 + 0.06 * e).toFixed(4) + ")";
      win.style.filter = e < 0.999 ? "blur(" + ((1 - e) * 10).toFixed(2) + "px)" : "none";
      for (var i = 0; i < layers.length; i++) {
        var L = layers[i], d = L.data, fade = d.fade || 0;
        var on = t >= d.show[0] && t <= d.show[1];
        L.node.style.opacity = on ? (fade > 0 ? ramp(t, d.show[0], fade, E.io2) : 1) : 0;
        if (!on) continue;
        camera(L, t);
        L.node.style.transform = "translate3d(" + L.tx.toFixed(2) + "px," + L.ty.toFixed(2) + "px,0) scale(" + L.scale.toFixed(5) + ")";
      }
    });
    (sc.rings || []).forEach(function (ring) {
      var node = el("div", "ring", view);
      hook(function (t) {
        var L = layers[ring.layer]; if (!L || t < ring.from || t > ring.to + 0.25) { node.style.opacity = 0; return; }
        var a = ramp(t, ring.from, 0.45, E.back), o = Math.min(ramp(t, ring.from, 0.2, E.out3), 1 - ramp(t, ring.to, 0.25, E.in2));
        var pulse = 0.5 + 0.5 * Math.sin((t - ring.from) * 4.2);
        var w = Math.max(40, ring.w * L.scale), h = Math.max(30, ring.h * L.scale);
        node.style.width = w + "px"; node.style.height = h + "px";
        node.style.opacity = o;
        node.style.boxShadow = "0 0 0 " + (4 + pulse * 7).toFixed(1) + "px " + rgba(world.accent, 0.18) + ", 0 0 34px " + rgba(world.accent, 0.35);
        node.style.transform = "translate3d(" + (L.tx + ring.x * L.scale).toFixed(2) + "px," + (L.ty + ring.y * L.scale).toFixed(2) + "px,0) scale(" + (1.14 - 0.14 * a).toFixed(4) + ")";
      });
    });
    var keys = sc.cursor || [];
    if (keys.length > 0) {
      var ripple = el("div", "ripple", view), cursor = el("div", "cursor", view);
      cursor.innerHTML = '<svg viewBox="0 0 24 24" width="34" height="34"><path d="M5 2.5l14 11.2-6.3.9 3.6 6.9-2.7 1.4-3.6-7-4.9 4.3z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
      hook(function (t) {
        var first = keys[0].t, last = keys[keys.length - 1].t;
        if (t < first || t > last + 1.1) { cursor.style.opacity = 0; ripple.style.opacity = 0; return; }
        var a = keys[0], b = keys[0];
        for (var i = 0; i < keys.length - 1; i++) if (t >= keys[i].t) { a = keys[i]; b = keys[i + 1]; }
        if (t >= last) a = b = keys[keys.length - 1];
        var p = b.t > a.t ? E.io3(clamp((t - a.t) / (b.t - a.t))) : 1, L = layers[b.layer] || layers[0];
        var x = L.tx + (a.x + (b.x - a.x) * p) * L.scale, y = L.ty + (a.y + (b.y - a.y) * p) * L.scale, press = 1, ro = 0, rs = 0;
        for (var j = 0; j < keys.length; j++) if (keys[j].click && t >= keys[j].t) { var q = (t - keys[j].t) / 0.5; if (q < 1) { ro = 1 - q; rs = E.out3(q); press = q < 0.25 ? 0.84 : 1; } }
        cursor.style.opacity = Math.min(ramp(t, first, 0.25, E.out3), 1 - ramp(t, last + 0.8, 0.3, E.in2));
        cursor.style.transform = "translate3d(" + x.toFixed(2) + "px," + y.toFixed(2) + "px,0) scale(" + press + ")";
        ripple.style.opacity = ro; ripple.style.transform = "translate3d(" + x.toFixed(2) + "px," + y.toFixed(2) + "px,0) scale(" + (0.2 + rs).toFixed(3) + ")";
      });
    }
    addChip(R.x + R.w / 2, R.y + R.h + (V ? 30 : 24));
  }

  /* ---------- the logo exactly as the site shows it, on the colour it sits on there ---------- */
  function logoPlate(maxW, maxH, centerY, start) {
    if (!sc.logo) return null;
    var ratio = Math.min(maxW / sc.logo.w, maxH / sc.logo.h), w = sc.logo.w * ratio, h = sc.logo.h * ratio, padX = h * 0.55 + 26, padY = h * 0.38 + 18;
    var plate = el("div", "plate"); plate.style.width = (w + padX * 2) + "px"; plate.style.height = (h + padY * 2) + "px";
    place(plate, W / 2 - w / 2 - padX, centerY - h / 2 - padY);
    plate.style.background = S.brand.logoBackground || "#ffffff";
    plate.style.boxShadow = "0 30px 80px -24px " + rgba(world.accent, 0.5) + ", 0 0 0 1px rgba(255,255,255,.14)";
    var img = el("img", "", plate); img.src = sc.logo.img; img.style.width = w + "px"; img.style.height = h + "px";
    hook(function (t) {
      var p = ramp(t, start, 0.9), f = Math.sin(t * 0.7) * 5;
      plate.style.opacity = p;
      plate.style.transform = "perspective(1600px) translate3d(0," + ((1 - p) * 44 + f).toFixed(2) + "px,0) rotateX(" + ((1 - p) * 14).toFixed(2) + "deg) scale(" + (0.9 + 0.1 * p).toFixed(4) + ")";
      plate.style.filter = p < 0.999 ? "blur(" + ((1 - p) * 9).toFixed(2) + "px)" : "none";
    });
    return { h: h + padY * 2, wide: sc.logo.w / sc.logo.h > 2.3 };
  }

  function buildIntro() {
    var wide = !!sc.logo && sc.logo.w / sc.logo.h > 2.3, mid = H * (V ? 0.42 : 0.44), top = wide ? H * (V ? 0.4 : 0.41) : mid - (V ? 150 : 120);
    var plate = logoPlate(wide ? (V ? 760 : 820) : (V ? 620 : 640), V ? 200 : 180, top, 0.1), y = mid;
    var showName = !plate || !plate.wide;
    if (plate && !showName) y = top + plate.h / 2 + 6;
    if (showName) {
      var name = el("div", "center name"); name.style.top = (plate ? mid + 40 : mid - (V ? 90 : 110)) + "px";
      var size = fit(name, W - (V ? 120 : 400), V ? 136 : 168, 60);
      rise(split(name, sc.title || S.brand.name, false), plate ? 0.5 : 0.2, 0.055, 60);
      y = (plate ? mid + 40 : mid - (V ? 90 : 110)) + size * 1.1;
    }
    var rule = el("div", "rule"); rule.style.width = "220px"; place(rule, W / 2 - 110, y + (V ? 46 : 34));
    hook(function (t) { rule.style.transform = "scaleX(" + ramp(t, 1.0, 0.9).toFixed(4) + ")"; rule.style.opacity = 0.9; });
    if (sc.subtitle) {
      var sub = el("div", "center serif"); sub.style.top = (y + (V ? 84 : 62)) + "px"; sub.style.padding = "0 " + (V ? 70 : 260) + "px"; sub.style.fontSize = (V ? 58 : 54) + "px"; sub.style.lineHeight = "1.18";
      sub.style.opacity = "0.92";
      rise(split(sub, sc.subtitle, true), Math.max(1.15, T(1) - 0.1), 0.07, 34);
    }
    var wash = el("div", "wash"); wash.style.background = S.nextWash || world.to;
    hook(function (t) { wash.style.opacity = ramp(t, D - 0.6, 0.6, E.in2); });
  }

  function buildOutro() {
    var mid = H * (V ? 0.42 : 0.44), plate = logoPlate(V ? 560 : 600, V ? 150 : 140, mid - (V ? 120 : 100), 0.1), y = mid + 10;
    // The line under the logo starts clear of the plate, however tall the logo is.
    if (plate) y = Math.max(y, mid - (V ? 120 : 100) + plate.h / 2 + 8);
    if (!plate) {
      var name = el("div", "center name"); name.style.top = (mid - 150) + "px"; fit(name, W - (V ? 120 : 400), V ? 110 : 128, 56);
      rise(split(name, sc.title || S.brand.name, false), 0.15, 0.05, 50);
    }
    if (sc.subtitle) {
      var line = el("div", "center serif"); line.style.top = (y + (V ? 40 : 30)) + "px"; line.style.padding = "0 " + (V ? 70 : 240) + "px"; line.style.fontSize = (V ? 66 : 68) + "px"; line.style.lineHeight = "1.14";
      rise(split(line, sc.subtitle, true), 0.55, 0.08, 38);
      y += (V ? 40 : 30) + line.offsetHeight;
    }
    var pill = el("div", "pill", stage, sc.url || S.brand.host);
    pill.style.top = (y + (V ? 70 : 56)) + "px"; pill.style.left = (W / 2 - pill.offsetWidth / 2) + "px";
    pill.style.boxShadow = "0 24px 60px -18px " + rgba(world.accent, 0.7);
    var at = Math.max(1.3, Math.min(D - 2.2, T(Math.max(1, beats.length - 1)) - 0.1));
    hook(function (t) {
      var p = ramp(t, at, 0.7, E.back), o = ramp(t, at, 0.3, E.out3);
      pill.style.opacity = o; pill.style.transform = "translate3d(0," + ((1 - o) * 26 + Math.sin(t * 0.8) * 3).toFixed(2) + "px,0) scale(" + (0.8 + 0.2 * p).toFixed(4) + ")";
    });
  }

  /* ---------- a phone holding the real mobile page, scrolling ---------- */
  function buildMobile() {
    addTag();
    var k = V ? 1.3 : 1.12, pw = 392 * k, ph = 812 * k, px = V ? (W - pw) / 2 : 1200, py = V ? 410 : (H - ph) / 2 - 6;
    var title = el("div", "title"); title.style.fontSize = (V ? 100 : 112) + "px";
    if (V) { place(title, 50, 172); title.style.width = (W - 100) + "px"; } else { place(title, 170, 290); title.style.width = "900px"; }
    rise(split(title, sc.title || "", true), 0.15, 0.09, 46);
    var bullets = (sc.bullets || []).slice(0, 3);
    if (!V) bullets.forEach(function (text, i) {
      var chip = el("div", "chip", stage, text), at = Math.max(1.0 + i * 0.5, T(1 + i) < D ? T(1 + i) : 1.0 + i * 0.6);
      chip.appendChild(document.createTextNode(""));
      chip.style.height = "64px"; chip.style.borderRadius = "32px"; chip.style.fontSize = "29px"; chip.style.padding = "0 30px 0 24px";
      place(chip, 170, 290 + title.offsetHeight + 60 + i * 86);
      hook(function (t) { var p = ramp(t, at, 0.6); chip.style.opacity = p; chip.style.transform = "translate3d(" + ((1 - p) * -40).toFixed(2) + "px,0,0)"; });
    });
    var phone = el("div", "phone"); place(phone, px, py); phone.style.width = pw + "px"; phone.style.height = ph + "px"; phone.style.borderRadius = (58 * k) + "px";
    var screen = el("div", "screen", phone), inset = 13 * k, sw = pw - inset * 2, sh = ph - inset * 2;
    place(screen, inset, inset); screen.style.width = sw + "px"; screen.style.height = sh + "px"; screen.style.borderRadius = (46 * k) + "px";
    var img = el("img", "layer", screen); img.src = sc.phone.img; img.style.width = sc.phone.srcW + "px"; img.style.height = sc.phone.srcH + "px";
    var island = el("div", "island", phone); island.style.transform = "scale(" + k + ")";
    var scale = sw / sc.phone.srcW, travel = Math.max(0, sc.phone.srcH * scale - sh);
    hook(function (t) {
      var e = ramp(t, 0.1, 1.0), float = Math.sin(t * 0.7) * 8;
      phone.style.opacity = e;
      phone.style.transform = "perspective(2200px) translate3d(0," + ((1 - e) * 110 + float).toFixed(2) + "px,0) rotateY(" + (V ? 0 : -(16 - 9 * e)).toFixed(2) + "deg) rotateX(" + ((1 - e) * 10 + 2).toFixed(2) + "deg) rotate(" + (V ? 0 : (1 - e) * 3).toFixed(2) + "deg)";
      phone.style.filter = e < 0.999 ? "blur(" + ((1 - e) * 10).toFixed(2) + "px)" : "none";
      var s = E.io2(clamp((t - 1.0) / Math.max(1, D - 1.5)));
      img.style.transform = "translate3d(0," + (-travel * s).toFixed(2) + "px,0) scale(" + scale.toFixed(5) + ")";
    });
  }

  /* ---------- every feature as a card: what the pages could not show is still named ---------- */
  function buildFeatures() {
    addTag();
    var cards = (sc.cards || []).slice(0, V ? 5 : 6), cols = V ? 1 : (cards.length <= 4 ? 2 : 3), rows = Math.ceil(cards.length / cols);
    var title = el("div", "title"); title.style.fontSize = (V ? 92 : 84) + "px";
    place(title, V ? 50 : 150, V ? 180 : 128); title.style.width = (W - (V ? 100 : 300)) + "px";
    rise(split(title, sc.title || "", true), 0.15, 0.08, 40);
    var left = V ? 50 : 150, gap = V ? 22 : 28, top = (V ? 180 : 128) + title.offsetHeight + (V ? 60 : 56);
    var cw = (W - left * 2 - gap * (cols - 1)) / cols, room = H - top - (V ? 500 : 130), ch = Math.min(V ? 230 : 340, (room - gap * (rows - 1)) / rows);
    top += Math.max(0, (room - rows * ch - gap * (rows - 1)) * 0.4);
    cards.forEach(function (card, i) {
      var node = el("div", "fcard"), col = i % cols, row = Math.floor(i / cols);
      node.setAttribute("dir", "auto");
      place(node, left + col * (cw + gap), top + row * (ch + gap)); node.style.width = cw + "px"; node.style.height = ch + "px";
      el("b", "", node, (i < 9 ? "0" : "") + (i + 1));
      var name = el("h4", "", node, card.name), what = el("p", "", node, card.what);
      if (V) { name.style.fontSize = "44px"; name.style.margin = "10px 0 8px"; what.style.fontSize = "28px"; node.style.padding = "24px 30px"; }
      else if (ch < 240) { name.style.fontSize = "33px"; what.style.fontSize = "21px"; }
      // The cards land one after another across the sentence, so the eye follows the voice.
      var at = 0.55 + i * Math.min(0.42, Math.max(0.18, (D - 2.4) / Math.max(1, cards.length)));
      hook(function (t) {
        var p = ramp(t, at, 0.75), o = ramp(t, at, 0.4, E.out3), float = Math.sin(t * 0.7 + i) * 3;
        node.style.opacity = o;
        node.style.transform = "perspective(1800px) translate3d(0," + ((1 - p) * 46 + float).toFixed(2) + "px,0) rotateX(" + ((1 - p) * 10).toFixed(2) + "deg) scale(" + (0.95 + 0.05 * p).toFixed(4) + ")";
        node.style.filter = p < 0.999 ? "blur(" + ((1 - p) * 6).toFixed(2) + "px)" : "none";
      });
    });
  }

  function finish() {
    addSubtitles();
    el("div", "vignette");
  }

  function ready() {
    var images = Array.prototype.slice.call(document.images);
    return Promise.all(images.map(function (img) { return img.decode ? img.decode().catch(function () {}) : Promise.resolve(); }));
  }
  var fonts = ['600 40px "Promo Display"', '500 40px "Promo Display"', 'italic 400 40px "Promo Serif"'];
  Promise.all(fonts.map(function (f) { return document.fonts.load(f).catch(function () {}); }))
    .then(function () { return document.fonts.ready; })
    .then(function () {
      if (sc.kind === "tour") buildTour(); else if (sc.kind === "features") buildFeatures(); else if (sc.kind === "mobile") buildMobile(); else if (sc.kind === "outro") buildOutro(); else buildIntro();
      finish();
      return ready();
    })
    .then(function () { window.seek(0); window.READY = true; })
    .catch(function (error) { window.FAILED = String(error && error.stack || error); });
})();
</script>
</body>
</html>`;
