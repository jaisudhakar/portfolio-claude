/* Mango Pickle — scroll story engine.
 *
 * Every scroll-driven visual is a pure function of scroll position: each frame
 * we read where a pinned section sits, turn that into progress 0..1 and draw
 * the matching frame. Scrolling back simply plays it in reverse.
 *
 * All footage comes from media/manifest.json (written by
 * production/tools/build_media.py). A scene whose media is not ready shows a
 * "Footage pending" plate instead, so layout can be reviewed before the
 * Higgsfield renders exist.
 */
(() => {
  "use strict";
  window.__mpOK = true;

  // ---------------------------------------------------------------- config
  const CONFIG = {
    manifest: "media/manifest.json",
    // Placeholders: replace with the brand's real details.
    email: "hello@example.com",
    orderEmail: "orders@example.com",
    phone: "+910000000000",
    phoneLabel: "+91 00000 00000",
    maxQty: 20,
  };
  const COLORS = { red: "#A8161A", cream: "#FFF3DF" };

  // ---------------------------------------------------------------- utils
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  const root = document.documentElement;
  const reduced = root.classList.contains("rm");
  const STACKED = matchMedia("(max-aspect-ratio: 1/1), (max-width: 640px)");
  const dpr = () => Math.min(window.devicePixelRatio || 1, 2);
  const rel = (el, base) => {
    const a = el.getBoundingClientRect(), b = base.getBoundingClientRect();
    return { left: a.left - b.left, top: a.top - b.top, width: a.width, height: a.height };
  };

  /* Place a frame so its product box fills a safe rectangle.
   * frame: {w,h,bbox:[x0,y0,x1,y1] normalised}. Returns {s,x,y} in container px.
   * Because every backdrop is graded to the page colour, any part of the frame
   * that falls short of the container edge is invisible. */
  function fitBox(f, safe, { fill = 0.92, anchorTop = false, maxScale = Infinity } = {}) {
    const b = f.bbox || [0, 0, 1, 1];
    const bw = (b[2] - b[0]) * f.w, bh = (b[3] - b[1]) * f.h;
    const s = Math.min((safe.width * fill) / bw, (safe.height * (anchorTop ? 1 : fill)) / bh, maxScale);
    const cx = ((b[0] + b[2]) / 2) * f.w, cy = ((b[1] + b[3]) / 2) * f.h;
    const x = safe.left + safe.width / 2 - cx * s;
    const y = anchorTop ? safe.top - b[1] * f.h * s : safe.top + safe.height / 2 - cy * s;
    return { s, x, y };
  }
  function coverBox(f, W, H) {
    const s = Math.max(W / f.w, H / f.h);
    return { s, x: (W - f.w * s) / 2, y: (H - f.h * s) / 2 };
  }
  function applyTransform(el, f, t) {
    el.style.width = f.w + "px";
    el.style.height = f.h + "px";
    el.style.transform = `translate3d(${t.x}px, ${t.y}px, 0) scale(${t.s})`;
  }
  function placePlate(plate, r, inset = 0) {
    Object.assign(plate.style, {
      left: r.left + inset + "px", top: r.top + inset + "px",
      width: Math.max(0, r.width - inset * 2) + "px", height: Math.max(0, r.height - inset * 2) + "px",
    });
  }

  // ---------------------------------------------------------------- scroll
  let lenis = null;
  if (!reduced && window.Lenis) {
    lenis = new window.Lenis({ lerp: 0.1, smoothWheel: true, wheelMultiplier: 1, touchMultiplier: 1.2 });
  }
  const lock = () => { root.classList.add("is-locked"); lenis && lenis.stop(); };
  const unlock = () => { root.classList.remove("is-locked"); lenis && lenis.start(); };
  const scrollToY = (y) => {
    if (lenis) lenis.scrollTo(y, { duration: 1.4 });
    else window.scrollTo({ top: y, behavior: "auto" });
  };

  // ============================================================== NAV
  const nav = $(".nav");
  const themed = $$("[data-theme]").filter((el) => el !== nav);
  let lastY = window.scrollY, navHidden = false;

  function updateNav() {
    const y = window.scrollY;
    const probe = nav.offsetHeight / 2;
    for (const s of themed) {
      const r = s.getBoundingClientRect();
      if (r.top <= probe && r.bottom > probe) {
        if (nav.dataset.theme !== s.dataset.theme) nav.dataset.theme = s.dataset.theme;
        break;
      }
    }
    const dy = y - lastY;
    if (reduced || root.classList.contains("is-locked") || y < nav.offsetHeight * 2) setNav(false);
    else if (dy > 4) setNav(true);
    else if (dy < -4) setNav(false);
    lastY = y;
  }
  function setNav(hide) {
    if (hide === navHidden) return;
    navHidden = hide;
    nav.classList.toggle("is-hidden", hide);
  }
  nav.addEventListener("focusin", () => setNav(false));

  // ============================================================== INTRO
  const intro = {
    el: $(".intro"),
    stage: $(".intro-stage"),
    video: $(".intro-video"),
    still: $(".intro-still"),
    media: null,      // the element showing the footage: video, or photo still
    matte: $(".intro-matte"),
    pile: $(".intro-pile"),     // raw mangoes dropping into the crate (canvas)
    front: $(".intro-front"),   // the crate's front wall, laid over the mangoes
    fruit: null,                // the mango sprite
    title: $(".intro-title"),
    inner: $(".intro-title-inner"),
    safeEl: $(".intro-safe"),
    plate: $(".intro .pending"),
    v: null,          // active variant from the manifest
    tCover: null, tFit: null,
    state: "idle",    // idle | playing | rising | done
    raf: 0,
    onDone: null,
  };

  function introVariant(scene) {
    if (!scene || !scene.ready) return null;
    const portrait = window.innerHeight > window.innerWidth * 1.05;
    return (portrait && scene.variants.portrait) || scene.variants.landscape || scene.variants.portrait || null;
  }

  function layoutIntro() {
    const W = intro.el.clientWidth, H = intro.el.clientHeight;
    const safe = rel(intro.safeEl, intro.el);
    const v = intro.v;
    const navBottom = nav.offsetHeight + 8;

    // Measure the title at 100px, then scale to the width we want.
    intro.title.style.fontSize = "100px";
    const natW = intro.inner.offsetWidth || 600;

    if (!v) {
      // No footage yet: centre the title in the safe area.
      const fs = Math.min(100 * (W * 0.9) / natW, safe.height * 0.42);
      intro.title.style.fontSize = fs + "px";
      const boxH = intro.title.offsetHeight;
      intro.title.style.top = safe.top + safe.height / 2 - boxH / 2 + "px";
      intro.title.style.clipPath = "none";
      intro.inner.style.setProperty("--rise", "0px");
      placePlate(intro.plate, safe, Math.min(safe.width, safe.height) * 0.08);
      return;
    }

    const still = intro.kind === "still";
    // A single fruit photo (with a body) is laid out differently from a crate.
    const single = still && !!v.body;
    // A crate (photo or video) keeps the top of the screen free for the title.
    const crate = !single;
    intro.tCover = coverBox(v, W, H);
    // A single fruit sits a little smaller, leaving the title room to read.
    // An empty crate photo keeps the top of the screen free for the title,
    // which stands mostly above its rim.
    const fitSafe = crate
      ? { left: safe.left, top: safe.top + safe.height * 0.3, width: safe.width, height: safe.height * 0.7 }
      : safe;
    intro.tFit = fitBox(v, fitSafe, { fill: single ? 0.8 : 0.94, maxScale: intro.tCover.s * 1.35 });
    if (still && !single) {
      // The opening close-up of a crate photo: well inside the frame, centred on
      // its slotted front wall, so the pull-back starts on the plastic.
      const f = v.focus || [(v.bbox[0] + v.bbox[2]) / 2, (v.bbox[1] + v.bbox[3]) / 2];
      const cs = intro.tCover.s * 1.9;
      intro.tCover = { s: cs, x: W / 2 - f[0] * v.w * cs, y: H / 2 - f[1] * v.h * cs };
    }
    const { s, x, y } = intro.tFit;
    const crateL = x + v.bbox[0] * v.w * s, crateR = x + v.bbox[2] * v.w * s;
    const crateB = y + v.bbox[3] * v.h * s;
    const rimY = y + (v.rimY ?? v.fruitTop) * v.h * s;
    // Behind a crate photo the title stands on the rim, or on the top of the
    // heap of mangoes once they have dropped in.
    const fruitY = still && !single && v.pile ? Math.min(rimY, y + v.pile.top * v.h * s)
      : y + v.fruitTop * v.h * s;
    // A single fruit: the title can hide behind the fruit body only.
    const bodyL = single ? x + v.body[0] * v.w * s : crateL;
    const bodyR = single ? x + v.body[1] * v.w * s : crateR;
    const bodyB = single && v.fruitBottom ? y + v.fruitBottom * v.h * s : crateB;

    // Title width tracks the crate; never wider than the screen. Behind a
    // single fruit it runs wider, so most letters clear the fruit.
    let fs = (100 * Math.min(W * (single ? 0.92 : 0.94), (crateR - crateL) * (single ? 1.75 : 1.04))) / natW;
    intro.title.style.fontSize = fs + "px";
    let boxH = intro.title.offsetHeight;
    // Upper half must clear the nav bar.
    // Share of the title box above the fruit line (the topmost fruit). The box
    // carries space above and below the letters, so 0.88 stands the letters on
    // the top of the heap: the whole name reads, with only the tallest mangoes
    // just touching the foot of the letters.
    const above = crate ? (still ? (v.pile ? 0.6 : 0.68) : 0.88) : 0.5;
    if (fruitY - boxH * above < navBottom) {
      fs *= Math.max(0.3, (fruitY - navBottom) / (boxH * above));
      intro.title.style.fontSize = fs + "px";
      boxH = intro.title.offsetHeight;
    }
    // Behind an empty crate most of each letter stands clear of the rim (68%).
    const top = fruitY - boxH * above;
    intro.title.style.top = top + "px";

    // Hide the title wherever it would show below the crate: inside the crate's
    // width the matte (cut from the last frame) does the hiding down to the crate
    // floor; outside it the title is cut at the crate rim. With a single fruit
    // the title is cut at its own resting baseline, so it rises out of nowhere
    // but the fruit.
    const Ly = single ? boxH * 1.2 : rimY - top, By = bodyB - top;   // 1.2: room for the g's tail
    intro.title.style.clipPath =
      `polygon(-10% -80%, 110% -80%, 110% ${Ly}px, ${bodyR}px ${Ly}px, ${bodyR}px ${By}px, ${bodyL}px ${By}px, ${bodyL}px ${Ly}px, -10% ${Ly}px)`;
    if (intro.state !== "done") intro.inner.style.setProperty("--rise", boxH * 0.74 + "px");

    applyTransform(intro.matte, v, intro.tFit);
    drawIntroFrame();
  }

  // Interpolate from full-screen cover (opening close-up) to the safe fit.
  function introTransform() {
    const v = intro.v, a = intro.tCover, b = intro.tFit;
    if (!v || !a || !b) return null;
    let k = 1;
    if (intro.state === "playing" && intro.kind === "still") {
      k = smooth(clamp(intro.pull || 0));
    } else if (intro.state === "playing" && intro.video.duration) {
      const t = intro.video.currentTime / intro.video.duration;
      k = smooth(clamp((t - v.coverUntil) / (v.blend || 0.12)));
    }
    const s = Math.exp(lerp(Math.log(a.s), Math.log(b.s), k));
    const cx = ((v.bbox[0] + v.bbox[2]) / 2) * v.w, cy = ((v.bbox[1] + v.bbox[3]) / 2) * v.h;
    const px = lerp(a.x + cx * a.s, b.x + cx * b.s, k), py = lerp(a.y + cy * a.s, b.y + cy * b.s, k);
    return { t: { s, x: px - cx * s, y: py - cy * s }, k };
  }
  function drawIntroFrame() {
    const r = introTransform();
    if (!r) return;
    applyTransform(intro.media, intro.v, r.t);
    intro.media.classList.toggle("feather", r.k > 0.02);
    if (intro.v.pile) {
      // The canvas reaches one photo-height above the photo, so the mangoes
      // fall in from off-screen.
      const v = intro.v;
      applyTransform(intro.pile, { w: v.w, h: v.h * 2 }, { s: r.t.s, x: r.t.x, y: r.t.y - v.h * r.t.s });
      applyTransform(intro.front, intro.v, r.t);
    }
  }
  function introLoop() {
    drawIntroFrame();
    if (intro.state === "playing") intro.raf = requestAnimationFrame(introLoop);
  }

  function initIntro(scene, onDone) {
    intro.onDone = onDone;
    intro.v = introVariant(scene);
    intro.kind = scene && scene.kind;
    const v = intro.v;

    if (!v) {
      intro.plate.hidden = false;
      layoutIntro();
      finishIntro(true);
      return;
    }
    intro.matte.src = v.matte;
    if (intro.kind === "still") {
      // A real photo stands in for the reel: show it, then lift the title.
      intro.media = intro.still;
      intro.still.src = v.poster;
      intro.still.hidden = false;
      if (v.pile) {
        intro.pile.width = v.w;
        intro.pile.height = v.h * 2;
        intro.pile.hidden = intro.front.hidden = false;
        intro.front.src = v.pile.front;
        intro.fruit = new Image();
        intro.fruit.src = v.pile.fruit.src;
      }
      intro.video.hidden = true;
      intro.video.removeAttribute("preload");
      initIntroStill();
      return;
    }
    intro.media = intro.video;
    intro.video.poster = v.poster;
    const webm = v.webm && intro.video.canPlayType('video/webm; codecs="vp9"');
    intro.video.src = webm ? v.webm : v.mp4;

    if (reduced) {
      intro.state = "done";
      intro.video.preload = "none";
      layoutIntro();
      intro.matte.classList.add("on");
      finishIntro(true);
      return;
    }

    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    window.scrollTo(0, 0);
    lock();
    intro.el.classList.add("is-playing");
    intro.state = "playing";
    layoutIntro();

    let started = false;
    const fail = setTimeout(() => { if (!started) endReel(); }, 4500);
    intro.video.addEventListener("playing", () => {
      started = true;
      clearTimeout(fail);
      // Hard stop in case "ended" never fires.
      setTimeout(endReel, ((intro.video.duration || 10) + 2.5) * 1000);
    }, { once: true });
    intro.video.addEventListener("ended", endReel, { once: true });
    intro.video.addEventListener("error", endReel, { once: true });
    const p = intro.video.play();
    if (p && p.catch) p.catch(endReel);
    introLoop();
  }

  /* Raw mangoes dropping into the crate. Each one falls under real gravity
   * (photo pixels: the crate is ~50 cm across, about 1,050 px), turns as it
   * falls, lands, bounces once and settles. t = seconds since the first drop;
   * Infinity draws the settled heap. */
  const G = 20000;                       // 9.8 m/s² in photo pixels
  function pileDone(P) {
    let end = 0;
    for (const it of P.items) end = Math.max(end, it.delay + Math.sqrt((2 * (it.y + 700)) / G) * 1.5);
    return end + 0.15;
  }
  function drawPile(t) {
    const v = intro.v, P = v && v.pile, img = intro.fruit;
    if (!P || !img || !img.complete || !img.naturalWidth) return;
    const ctx = intro.pile.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, v.w, v.h * 2);
    ctx.setTransform(1, 0, 0, 1, 0, v.h);      // photo coordinates
    ctx.shadowColor = "rgba(40, 25, 5, 0.38)";
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 9;
    const fw = P.fruit.w, fh = P.fruit.h;
    for (const it of P.items) {
      const lt = t - it.delay;
      if (lt < 0) continue;
      const y0 = -700, D = it.y - y0;
      const tf = Math.sqrt((2 * D) / G);          // time to land
      let y = it.y, rot = it.rot;
      if (lt < tf) {
        y = y0 + 0.5 * G * lt * lt;
        rot = it.rot + it.spin * (1 - lt / tf);
      } else {
        const vb = G * tf * 0.22, tb = lt - tf;     // one small bounce
        const up = vb * tb - 0.5 * G * tb * tb;
        if (up > 0) y = it.y - up;
        rot = it.rot + 5 * Math.exp(-tb * 7) * Math.sin(tb * 22);
      }
      ctx.save();
      ctx.translate(it.x, y);
      ctx.rotate((rot * Math.PI) / 180);
      const w = fw * it.s, h = fh * it.s;
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
      ctx.restore();
    }
  }
  function settlePile() {
    if (!intro.v || !intro.v.pile || !intro.fruit) return;
    const go = () => drawPile(Infinity);
    if (intro.fruit.complete) go(); else intro.fruit.addEventListener("load", go, { once: true });
  }

  function initIntroStill() {
    if (reduced) {
      intro.state = "done";
      settlePile();
      layoutIntro();
      intro.matte.classList.add("on");
      finishIntro(true);
      return;
    }
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    window.scrollTo(0, 0);
    lock();
    intro.el.classList.add("is-playing");
    intro.state = "playing";
    layoutIntro();
    const ready = (img) => (img.decode ? img.decode().catch(() => {}) : Promise.resolve());
    const timeout = new Promise((r) => setTimeout(r, 2500));
    const single = !!(intro.v && intro.v.body);
    intro.pull = single ? 1 : 0;
    drawIntroFrame();
    const imgs = [intro.still, intro.matte].concat(intro.v.pile ? [intro.front, intro.fruit] : []);
    Promise.race([Promise.all(imgs.map(ready)), timeout]).then(() => {
      if (single) { setTimeout(endReel, 450); return; }
      // One smooth pull-back from the close-up to the whole crate, then the title.
      const dur = 2100, t0 = performance.now() + 250;
      const step = (now) => {
        if (intro.state !== "playing") return;
        intro.pull = clamp((now - t0) / dur);
        drawIntroFrame();
        if (intro.pull < 1) intro.raf = requestAnimationFrame(step);
        else if (intro.v.pile) dropMangoes();
        else setTimeout(endReel, 200);
      };
      intro.raf = requestAnimationFrame(step);
    });
  }

  function dropMangoes() {
    const end = pileDone(intro.v.pile), t0 = performance.now() + 120;
    const tick = (now) => {
      if (intro.state !== "playing") return;
      const t = (now - t0) / 1000;
      drawPile(t);
      if (t < end) intro.raf = requestAnimationFrame(tick);
      else setTimeout(endReel, 120);
    };
    intro.raf = requestAnimationFrame(tick);
  }

  // Footage has settled: lift the title from behind the crate.
  function endReel() {
    if (intro.state !== "playing") return;
    intro.state = "rising";
    cancelAnimationFrame(intro.raf);
    drawIntroFrame();
    intro.matte.classList.add("on");
    void intro.inner.offsetWidth;
    intro.el.classList.add("is-rising");
    let done = false;
    const finish = () => { if (!done) { done = true; finishIntro(false); } };
    intro.inner.addEventListener("transitionend", finish, { once: true });
    setTimeout(finish, 1600);
  }

  function finishIntro(instant) {
    if (intro.state === "done" && !instant && intro.el.classList.contains("is-done")) return;
    intro.state = "done";
    if (instant) {
      intro.inner.style.transition = "none";
      intro.el.classList.add("is-rising");
      void intro.inner.offsetWidth;
      intro.inner.style.transition = "";
    }
    intro.el.classList.remove("is-playing");
    intro.el.classList.add("is-done");
    unlock();
    const cb = intro.onDone;
    intro.onDone = null;
    cb && cb();
  }

  // User asked to go somewhere mid-reel: jump straight to the end state.
  function skipIntro() {
    if (intro.state !== "playing" && intro.state !== "rising") return;
    try { if (intro.video.duration) intro.video.currentTime = intro.video.duration; } catch (e) { /* not seekable yet */ }
    intro.video.pause();
    intro.state = "rising";
    cancelAnimationFrame(intro.raf);
    intro.pull = 1;
    drawIntroFrame();
    settlePile();
    intro.matte.classList.add("on");
    finishIntro(true);
  }

  // ============================================================== FRAME SEQUENCES
  class Sequence {
    constructor(canvas, { bg, safe, fill = 0.92, plate }) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.bg = bg;
      this.getSafe = safe;
      this.fill = fill;
      this.plate = plate;
      this.scene = null;
      this.frames = [];
      this.drawn = -1;
      this.p = 0;
      this.t = null;
      this.dirty = true;
    }
    setScene(scene) {
      this.scene = scene && scene.ready ? scene : null;
      this.stills = !!(this.scene && this.scene.kind === "stills");
      if (this.plate) this.plate.hidden = !!this.scene;
    }
    resize() {
      const c = this.canvas, d = dpr();
      const w = c.clientWidth, h = c.clientHeight;
      if (!w || !h) return;
      c.width = Math.round(w * d);
      c.height = Math.round(h * d);
      this.ctx.setTransform(d, 0, 0, d, 0, 0);
      const safe = this.getSafe();
      if (this.scene) this.t = fitBox(this.scene, safe, { fill: this.fill });
      else if (this.plate) placePlate(this.plate, safe, Math.min(safe.width, safe.height) * 0.06);
      this.dirty = true;
      this.render();
    }
    // Pick the smallest rendition that is still sharp at the drawn size.
    pickSize() {
      const sizes = (this.scene.sizes || [this.scene.w]).slice().sort((a, b) => a - b);
      const need = (this.t ? this.t.s : 1) * this.scene.w * dpr();
      return sizes.find((s) => s >= need * 0.9) || sizes[sizes.length - 1];
    }
    url(i, size) {
      const n = String(i + 1).padStart(4, "0");
      return this.scene.path.replace("{size}", size).replace("{n}", n);
    }
    load() {
      if (!this.scene || this.loading) return;
      this.loading = true;
      if (this.stills) {
        // A few real photos, shown by scroll position (crossfade or fill).
        this.frames = this.scene.layers.map(() => null);
        this.scene.layers.forEach((layer, i) => {
          const img = new Image();
          img.decoding = "async";
          img.onload = () => { this.frames[i] = img; this.dirty = true; this.render(); };
          img.src = layer.src;
        });
        return;
      }
      const N = this.scene.count, size = this.pickSize();
      this.frames = new Array(N).fill(null);
      // Coarse-to-fine order: scrubbing works early, detail fills in.
      const order = [], seen = new Set();
      const push = (i) => { if (i >= 0 && i < N && !seen.has(i)) { seen.add(i); order.push(i); } };
      push(Math.round(this.p * (N - 1)));
      push(0); push(N - 1);
      for (const step of [32, 16, 8, 4, 2, 1]) for (let i = 0; i < N; i += step) push(i);
      let next = 0, active = 0;
      const pump = () => {
        while (active < 6 && next < order.length) {
          const i = order[next++];
          const img = new Image();
          img.decoding = "async";
          active++;
          img.onload = () => {
            active--;
            this.frames[i] = img;
            if (Math.abs(i - this.target()) < Math.abs(this.drawn - this.target()) || this.drawn < 0) this.dirty = true;
            pump();
          };
          img.onerror = () => { active--; pump(); };
          img.src = this.url(i, size);
        }
      };
      pump();
    }
    target() { return this.scene ? Math.round(this.p * (this.scene.count - 1)) : 0; }
    nearest(i) {
      const f = this.frames, N = f.length;
      if (f[i]) return i;
      for (let d = 1; d < N; d++) {
        if (i - d >= 0 && f[i - d]) return i - d;
        if (i + d < N && f[i + d]) return i + d;
      }
      return -1;
    }
    setProgress(p) {
      if (p === this.p && !this.dirty) return;
      if (this.stills) this.dirty = true;
      this.p = p;
      this.render();
    }
    render() {
      if (!this.scene || !this.t) return;
      if (this.stills) return this.renderStills();
      const i = this.nearest(this.target());
      if (i < 0 || (i === this.drawn && !this.dirty)) return;
      this.drawn = i;
      this.dirty = false;
      const ctx = this.ctx, W = this.canvas.clientWidth, H = this.canvas.clientHeight;
      const { s, x, y } = this.t, w = this.scene.w * s, h = this.scene.h * s;
      ctx.fillStyle = this.bg;
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(this.frames[i], x, y, w, h);
      this.feather(x, y, w, h);
    }
    // Feather the frame edges into the page colour.
    feather(x, y, w, h) {
      const ctx = this.ctx;
      const f = Math.min(w, h) * 0.06;
      const band = (x0, y0, x1, y1, rx, ry, rw, rh) => {
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, this.bg);
        g.addColorStop(1, this.bg + "00");
        ctx.fillStyle = g;
        ctx.fillRect(rx, ry, rw, rh);
      };
      band(x, 0, x + f, 0, x - 1, y - 1, f + 1, h + 2);
      band(x + w, 0, x + w - f, 0, x + w - f, y - 1, f + 1, h + 2);
      band(0, y, 0, y + f, x - 1, y - 1, w + 2, f + 1);
      band(0, y + h, 0, y + h - f, x - 1, y + h - f, w + 2, f + 1);
    }
    renderStills() {
      this.dirty = false;
      const ctx = this.ctx, W = this.canvas.clientWidth, H = this.canvas.clientHeight;
      const { s, x, y } = this.t, w = this.scene.w * s, h = this.scene.h * s;
      ctx.fillStyle = this.bg;
      ctx.fillRect(0, 0, W, H);
      if (this.scene.mode === "fill") this.drawFill(x, y, w, h);
      else this.drawSteps(x, y, w, h);
      this.feather(x, y, w, h);
    }
    // One photo per step, dissolving into the next around each step mark, each
    // easing in a little closer while it is on screen.
    drawSteps(x, y, w, h) {
      const ctx = this.ctx, L = this.frames, p = this.p;
      const m = this.scene.steps || L.map((_, i) => i / L.length), hw = 0.05;
      let base = 0, mix = 0;
      for (let i = 1; i < L.length; i++) {
        const t = smooth(clamp((p - (m[i] - hw)) / (2 * hw)));
        if (t >= 1) base = i;
        else { mix = t; break; }
      }
      const draw = (i, alpha) => {
        const img = L[i];
        if (!img || alpha <= 0) return;
        const a = m[i], b = i + 1 < m.length ? m[i + 1] : 1;
        const z = 1 + 0.04 * clamp((p - a + hw) / (b - a + 2 * hw));
        ctx.globalAlpha = alpha;
        ctx.drawImage(img, x - (w * z - w) / 2, y - (h * z - h) / 2, w * z, h * z);
        ctx.globalAlpha = 1;
      };
      draw(base, 1);
      if (mix > 0) draw(base + 1, mix);
    }
    // The empty jar fills from the base up, then the gold lid drops on.
    drawFill(x, y, w, h) {
      const ctx = this.ctx, sc = this.scene, p = this.p;
      const [empty, full, lid] = this.frames;
      const f = smooth(clamp((p - 0.04) / 0.74)), k = smooth(clamp((p - 0.8) / 0.18));
      if (empty) ctx.drawImage(empty, x, y, w, h);
      if (full && f > 0) {
        const ly = lerp(sc.fillFrom, sc.fillTo, f) * h, fe = (sc.feather || 0.05) * h;
        // Solid below the fill line...
        ctx.save();
        ctx.beginPath();
        ctx.rect(x - 1, y + ly, w + 2, h - ly + 1);
        ctx.clip();
        ctx.drawImage(full, x, y, w, h);
        ctx.restore();
        // ...and a soft edge above it.
        const d = dpr(), o = this.band || (this.band = document.createElement("canvas"));
        o.width = Math.max(1, Math.ceil(w * d));
        o.height = Math.max(1, Math.ceil(fe * d));
        const oc = o.getContext("2d");
        oc.setTransform(d, 0, 0, d, 0, 0);
        oc.globalCompositeOperation = "source-over";
        oc.drawImage(full, 0, -(ly - fe), w, h);
        oc.globalCompositeOperation = "destination-in";
        const g = oc.createLinearGradient(0, 0, 0, fe);
        g.addColorStop(0, "rgba(0,0,0,0)");
        g.addColorStop(1, "rgba(0,0,0,1)");
        oc.fillStyle = g;
        oc.fillRect(0, 0, w, fe);
        ctx.drawImage(o, x, y + ly - fe, w, fe);
      }
      if (lid && k > 0) {
        ctx.globalAlpha = clamp(k * 2.5);
        ctx.drawImage(lid, x, y - (1 - k) * (sc.lidDrop || 0.09) * h, w, h);
        ctx.globalAlpha = 1;
      }
    }
  }

  // ============================================================== PROCESS
  const process = {
    el: $(".process"),
    stage: $(".process .pin-stage"),
    copy: $(".process-copy"),
    wrap: $(".steps-wrap"),
    safeEl: $('[data-safe="process"]'),
    steps: $$(".process .step"),
    caps: $$(".process .cap"),
    line: $(".steps-line"),
    marks: [0, 0.36, 0.68],
    active: -1,
    seq: null,
  };
  process.seq = new Sequence($('canvas[data-scene="process"]'), {
    bg: COLORS.red,
    plate: $(".process .pin-stage > .pending"),
    safe: () => rel(process.safeEl, process.stage),
  });

  function layoutStepsLine() {
    const icons = process.steps.map((s) => $(".step-icon", s));
    const a = rel(icons[0], process.wrap), b = rel(icons[icons.length - 1], process.wrap);
    const L = process.line.style;
    L.left = a.left + a.width / 2 + "px";
    L.top = a.top + a.height / 2 - 1 + "px";
    L.width = b.left + b.width / 2 - (a.left + a.width / 2) + "px";
  }

  function updateProcess(p) {
    const m = process.marks;
    let active = 0;
    for (let i = 0; i < m.length; i++) if (p >= m[i]) active = i;
    // Line reaches icon i exactly when step i starts.
    const n = m.length - 1;
    let fill = 1;
    for (let i = 0; i < n; i++) {
      if (p < m[i + 1]) { fill = (i + clamp((p - m[i]) / (m[i + 1] - m[i]))) / n; break; }
    }
    process.line.style.setProperty("--p", fill.toFixed(4));
    if (active !== process.active) {
      process.active = active;
      process.steps.forEach((s, i) => {
        s.classList.toggle("is-on", i <= active);
        s.classList.toggle("is-now", i === active);
        if (i === active) s.setAttribute("aria-current", "step");
        else s.removeAttribute("aria-current");
      });
      process.caps.forEach((c, i) => {
        c.classList.toggle("is-now", i === active);
        if (i === active) c.removeAttribute("aria-hidden");
        else c.setAttribute("aria-hidden", "true");
      });
    }
    process.seq.setProgress(p);
  }

  // ============================================================== SHOP
  const shop = {
    swing: $(".hang-swing"),
    img: $(".hang-img"),
    el: $(".shop"),
    stage: $(".shop .pin-stage"),
    jarBox: $(".jar"),
    jarSafe: $(".jar-safe"),
    hang: $(".hang"),
    video: $(".hang-video"),
    hangPlate: $(".hang .pending"),
    mango: null,
    seq: null,
    inView: false,
  };
  shop.seq = new Sequence($('canvas[data-scene="jar"]'), {
    bg: COLORS.red,
    fill: 0.9,
    plate: $(".jar .pending"),
    safe: () => rel(shop.jarSafe, shop.jarBox),
  });

  function layoutMango() {
    const box = { left: 0, top: 0, width: shop.hang.clientWidth, height: shop.hang.clientHeight * 0.94 };
    if (!shop.mango) {
      placePlate(shop.hangPlate, { left: 0, top: shop.jarSafe.offsetTop, width: box.width, height: box.height * 0.6 }, 6);
      return;
    }
    if (shop.mango.kind === "still") {
      // Hang the photo by its stem tip from the top edge of the screen.
      const m = shop.mango, W = shop.hang.clientWidth, H = shop.hang.clientHeight;
      // Large, as in the reel: the fruit fills most of its column.
      const s = Math.min((W * 0.94) / m.w, (H * 0.6) / m.h);
      const px = m.pivot[0] * m.w * s, py = m.pivot[1] * m.h * s;
      Object.assign(shop.swing.style, { left: W / 2 - (m.w * s) / 2 + px + "px", top: "-2px" });
      Object.assign(shop.img.style, { width: m.w * s + "px", height: m.h * s + "px", left: -px + "px", top: -py + "px" });
      return;
    }
    const t = fitBox(shop.mango, box, { fill: 0.92, anchorTop: true });
    applyTransform(shop.video, shop.mango, t);
  }

  function initMango(scene) {
    shop.mango = scene && scene.ready ? scene : null;
    shop.hangPlate.hidden = !!shop.mango;
    if (!shop.mango) return;
    if (shop.mango.kind === "still") {
      shop.img.src = shop.mango.src;
      shop.swing.hidden = false;
      shop.video.hidden = true;
      layoutMango();
      return;
    }
    shop.video.classList.add("feather-top-open");
    shop.video.poster = scene.poster;
    layoutMango();
  }
  function loadMango() {
    if (!shop.mango || !shop.mango.mp4 || shop.video.src) return;
    const webm = shop.mango.webm && shop.video.canPlayType('video/webm; codecs="vp9"');
    shop.video.src = webm ? shop.mango.webm : shop.mango.mp4;
    shop.video.preload = reduced ? "none" : "auto";
    if (shop.inView && !reduced) shop.video.play().catch(() => {});
  }
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([e]) => {
      shop.inView = e.isIntersecting;
      if (!shop.video.getAttribute("src") || reduced) return;
      if (e.isIntersecting) shop.video.play().catch(() => {});
      else shop.video.pause();
    }, { rootMargin: "100px" }).observe(shop.el);
  }

  // ============================================================== PIN PROGRESS
  function pinProgress(section) {
    const r = section.getBoundingClientRect();
    const dist = r.height - window.innerHeight;
    return dist > 0 ? clamp(-r.top / dist) : 0;
  }
  // Scroll position that shows a pinned scene completed.
  function pinEndY(section) {
    const top = section.getBoundingClientRect().top + window.scrollY;
    return top + Math.max(0, section.offsetHeight - window.innerHeight);
  }

  function frame() {
    updateNav();
    if (reduced) return;
    updateProcess(pinProgress(process.el));
    shop.seq.setProgress(clamp(pinProgress(shop.el) / 0.9));
  }

  function raf(time) {
    lenis && lenis.raf(time);
    frame();
    requestAnimationFrame(raf);
  }

  function layoutAll() {
    layoutIntro();
    layoutStepsLine();
    // Stacked screens: the pinned jar takes what the order block leaves free,
    // so the block never slides under it.
    if (STACKED.matches && !reduced) {
      const free = window.innerHeight - form.offsetHeight;
      shop.stage.style.height = Math.max(220, Math.min(window.innerHeight * 0.56, free)) + "px";
      shop.stage.style.minHeight = "0";
    } else {
      shop.stage.style.height = shop.stage.style.minHeight = "";
    }
    process.seq.resize();
    shop.seq.resize();
    layoutMango();
    if (reduced) {
      updateProcess(1);
      shop.seq.setProgress(1);
    }
    frame();
  }
  let resizeRaf = 0;
  window.addEventListener("resize", () => {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(layoutAll);
  });
  window.addEventListener("orientationchange", () => setTimeout(layoutAll, 250));

  // ============================================================== LINKS
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute("href").slice(1);
    if (!id) return;
    e.preventDefault();
    skipIntro();
    let y = 0;
    if (id === "shop") y = pinEndY(shop.el);
    else if (id === "process" && a.dataset.step) {
      // Footer links land on their own step, just past where it starts.
      const top = process.el.getBoundingClientRect().top + window.scrollY;
      const dist = Math.max(0, process.el.offsetHeight - window.innerHeight);
      const m = process.marks, k = Number(a.dataset.step);
      const at = k < m.length - 1 ? (m[k] + m[k + 1]) / 2 : (m[k] + 1) / 2;
      y = top + dist * (reduced ? 0 : at);
    } else if (id !== "top") {
      const el = document.getElementById(id);
      if (!el) return;
      y = el.getBoundingClientRect().top + window.scrollY;
    }
    scrollToY(y);
    if (id === "shop" && a.dataset.goto === "order") {
      setTimeout(() => { const c = $(".size input:checked"); c && c.focus({ preventScroll: true }); }, 1500);
    }
  });

  // ============================================================== ORDER
  const form = $("#order");
  const qtyOut = $(".qty-n");
  const sheet = $("#sheet");
  let qty = 1;
  const inr = (n) => "₹" + n.toLocaleString("en-IN");
  const pad = (n) => String(n).padStart(2, "0");

  function syncSizes() {
    $$(".size").forEach((l) => l.classList.toggle("is-checked", $("input", l).checked));
  }
  form.addEventListener("change", syncSizes);
  syncSizes();

  function setQty(n) {
    qty = clamp(n, 1, CONFIG.maxQty);
    qtyOut.textContent = pad(qty);
    $('[data-qty="-1"]').disabled = qty <= 1;
    $('[data-qty="1"]').disabled = qty >= CONFIG.maxQty;
  }
  $$(".qty-btn").forEach((b) => b.addEventListener("click", () => setQty(qty + Number(b.dataset.qty))));
  setQty(1);

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const sel = $(".size input:checked");
    const grams = sel.value, price = Number(sel.dataset.price), total = price * qty;
    $('[data-out="size"]', sheet).textContent = `${grams} g`;
    $('[data-out="qty"]', sheet).textContent = pad(qty);
    $('[data-out="total"]', sheet).textContent = inr(total);
    const body = `Hello! I'd like to order:\n\nRaw Mango Pickle, ${grams} g × ${qty}\nTotal: ${inr(total)}\n\nName:\nDelivery address:\nPhone:`;
    $('[data-out="confirm"]', sheet).href =
      `mailto:${CONFIG.orderEmail}?subject=${encodeURIComponent(`Order: Raw Mango Pickle ${grams} g × ${qty}`)}&body=${encodeURIComponent(body)}`;
    if (typeof sheet.showModal === "function") {
      lenis && lenis.stop();
      sheet.showModal();
    } else {
      window.location.href = $('[data-out="confirm"]', sheet).href;
    }
  });
  sheet.addEventListener("close", () => { if (!root.classList.contains("is-locked")) lenis && lenis.start(); });
  sheet.addEventListener("click", (e) => { if (e.target === sheet) sheet.close(); });

  // ============================================================== CONTACT
  $$('[data-contact="email"]').forEach((a) => { a.href = `mailto:${CONFIG.email}`; a.textContent = CONFIG.email; });
  $$('[data-contact="phone"]').forEach((a) => { a.href = `tel:${CONFIG.phone}`; a.textContent = CONFIG.phoneLabel; });
  $$('[data-contact="order-email"]').forEach((el) => { el.textContent = CONFIG.orderEmail; });
  $$("[data-year]").forEach((el) => { el.textContent = new Date().getFullYear(); });

  // ============================================================== BOOT
  function loadLater(manifest) {
    // Later scenes load only once the intro has finished.
    process.seq.load();
    shop.seq.load();
    loadMango();
  }

  async function boot() {
    let manifest = { scenes: {} };
    try {
      const res = await fetch(CONFIG.manifest, { cache: "no-cache" });
      if (res.ok) manifest = await res.json();
    } catch (e) { /* file:// blocks fetch; fall back to media/manifest.js below */ }
    if (!manifest.scenes || !Object.keys(manifest.scenes).length) {
      if (window.MANIFEST && window.MANIFEST.scenes) manifest = window.MANIFEST;
    }
    const S = manifest.scenes || {};

    if (S.process && Array.isArray(S.process.steps)) process.marks = S.process.steps;
    process.seq.setScene(S.process);
    shop.seq.setScene(S.jar);
    initMango(S.mango);

    if (document.fonts && document.fonts.ready) {
      try { await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]); } catch (e) { /* ignore */ }
    }

    layoutAll();
    initIntro(S.intro, () => loadLater(manifest));
    if (!reduced) requestAnimationFrame(raf);
    else {
      window.addEventListener("scroll", updateNav, { passive: true });
      // Finished states, drawn once frames arrive.
      const settle = () => { process.seq.dirty = true; updateProcess(1); shop.seq.dirty = true; shop.seq.setProgress(1); };
      let n = 0;
      const tick = setInterval(() => { settle(); if (++n > 40) clearInterval(tick); }, 250);
    }
  }

  boot();
})();
