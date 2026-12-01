/* ==========================================================================
   The Heirloom Album — interactions
   ========================================================================== */
(function () {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = matchMedia("(pointer: fine)").matches;
  const isMobile = () => innerWidth <= 760;

  gsap.registerPlugin(ScrollTrigger);

  /* ------------------------------------------------------------ smooth scroll */
  let lenis = null;
  if (!reduce && window.Lenis) {
    lenis = new Lenis({ lerp: 0.075, wheelMultiplier: 0.9 });
    lenis.on("scroll", ScrollTrigger.update);
    gsap.ticker.add((t) => lenis.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
    lenis.stop();
  }
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute("href");
    const el = id === "#top" ? document.body : $(id);
    if (!el) return;
    e.preventDefault();
    if (lenis) lenis.scrollTo(id === "#top" ? 0 : el, { duration: 1.8 });
    else (id === "#top" ? scrollTo(0, 0) : el.scrollIntoView());
  });

  /* ------------------------------------------------------------ cursor */
  const cursor = $(".cursor");
  if (fine && !reduce) {
    document.documentElement.classList.add("has-cursor");
    const dot = $(".c-dot", cursor);
    const ring = $(".c-ring", cursor);
    const label = $(".c-label", cursor);
    const dx = gsap.quickTo(dot, "x", { duration: 0.08 });
    const dy = gsap.quickTo(dot, "y", { duration: 0.08 });
    const rx = gsap.quickTo(ring, "x", { duration: 0.45, ease: "power3" });
    const ry = gsap.quickTo(ring, "y", { duration: 0.45, ease: "power3" });
    addEventListener("pointermove", (e) => { dx(e.clientX); dy(e.clientY); rx(e.clientX); ry(e.clientY); });
    const zones = [
      [".book-stage", "Scroll"],
      [".ring-stage", "Drag"],
      [".card-stage", "Tilt"],
    ];
    zones.forEach(([sel, text]) => {
      const z = $(sel);
      if (!z) return;
      z.addEventListener("pointerenter", () => { label.textContent = text; cursor.classList.add("is-label"); });
      z.addEventListener("pointerleave", () => cursor.classList.remove("is-label"));
    });
    const loupeZone = $(".loupe-img");
    loupeZone.addEventListener("pointerenter", () => cursor.classList.add("is-hide"));
    loupeZone.addEventListener("pointerleave", () => cursor.classList.remove("is-hide"));
  }

  /* ------------------------------------------------------------ gold dust */
  (function dust() {
    const c = $(".dust");
    if (reduce || !c) return;
    const ctx = c.getContext("2d");
    let w, h, dpr, parts;
    const resize = () => {
      dpr = Math.min(devicePixelRatio || 1, 2);
      w = c.width = innerWidth * dpr;
      h = c.height = innerHeight * dpr;
      const count = Math.round(Math.min(90, (innerWidth * innerHeight) / 16000));
      parts = Array.from({ length: count }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        r: (Math.random() * 1.3 + 0.3) * dpr,
        vy: -(Math.random() * 0.25 + 0.05) * dpr,
        vx: (Math.random() - 0.5) * 0.12 * dpr,
        t: Math.random() * Math.PI * 2,
      }));
    };
    resize();
    addEventListener("resize", resize);
    gsap.ticker.add(() => {
      ctx.clearRect(0, 0, w, h);
      for (const p of parts) {
        p.x += p.vx; p.y += p.vy; p.t += 0.02;
        if (p.y < -10) { p.y = h + 10; p.x = Math.random() * w; }
        const a = 0.25 + Math.sin(p.t) * 0.25 + 0.2;
        ctx.beginPath();
        ctx.fillStyle = `rgba(246, 220, 140, ${a})`;
        ctx.shadowColor = "rgba(246, 220, 140, .8)";
        ctx.shadowBlur = 6 * dpr;
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  })();

  /* ------------------------------------------------------------ book */
  const stage = $(".book-stage");
  const wrap = $(".book-wrap");
  const book = $(".book");
  const leaves = $$(".leaf");
  const N = leaves.length;
  const hud = $(".book-hud");
  const hudN = $(".hud-n");
  const hudBar = $(".hud-bar b");
  const spreads = [
    "The cover",
    "Ex libris",
    "I · The muhurtham",
    "The varmala",
    "II · Just married",
    "III · The thali",
    "IV · The blessing",
  ];
  const pw = () => book.offsetWidth / 2;
  const closedPose = () =>
    isMobile()
      ? { x: -pw() / 2, y: innerHeight * 0.25, rotationX: 14, rotationZ: -3, scale: 0.94 }
      : { x: innerWidth * 0.2 - pw() / 2, y: 0, rotationX: 16, rotationZ: -5, scale: 0.92 };

  leaves.forEach((l, i) => (l.style.zIndex = 10 + N - i));

  let bookTl = null;
  const flipLeaf = (leaf, i) => ({
    rotationY: -180,
    duration: 1,
    ease: "power1.inOut",
    onUpdate() {
      const p = this.progress();
      leaf.style.zIndex = p > 0.5 ? 10 + i : 10 + N - i;
      leaf.style.setProperty("--shade", Math.sin(p * Math.PI).toFixed(3));
    },
  });

  // Desktop: the whole spread is visible and pages turn in place.
  // Phone: the camera zooms in and pans like a reader's eye, page by page.
  function buildBook(mobile) {
    const S = 1.85; // phone zoom
    const units = mobile ? 1.2 + N * 1.9 : N + 1.4;
    bookTl = gsap.timeline({
      defaults: { ease: "none" },
      scrollTrigger: {
        trigger: ".book-sec",
        start: "top top",
        end: () => `+=${innerHeight * units * (mobile ? 0.75 : 1)}`,
        pin: true,
        scrub: 1,
        refreshPriority: 10,
        invalidateOnRefresh: true,
        onUpdate: (self) => {
          const flipped = leaves.filter((l) => gsap.getProperty(l, "rotationY") < -90).length;
          hudN.textContent = spreads[flipped];
          hudBar.style.transform = `scaleX(${self.progress})`;
        },
      },
    });
    const rightPage = () => (mobile ? -pw() * S / 2 : 0);
    const leftPage = () => pw() * S / 2;
    bookTl
      .fromTo(wrap, {
        x: () => closedPose().x, y: () => closedPose().y, rotationX: () => closedPose().rotationX,
        rotationZ: () => closedPose().rotationZ, scale: () => closedPose().scale,
      }, { x: rightPage, y: 0, rotationX: mobile ? 0 : 5, rotationZ: 0, scale: mobile ? S : 1, duration: 1, ease: "power2.inOut", immediateRender: true }, 0)
      .to(".hero-copy", { opacity: 0, x: -60, duration: 0.6, ease: "power1.in" }, 0)
      .to(hud, { opacity: 1, duration: 0.3 }, 0.6);

    let t = mobile ? 1.15 : 0.75;
    leaves.forEach((leaf, i) => {
      bookTl.to(leaf, flipLeaf(leaf, i), t);
      if (mobile) {
        bookTl.to(wrap, { x: leftPage, duration: 1, ease: "power2.inOut" }, t);
        if (i < N - 1) bookTl.to(wrap, { x: rightPage, duration: 0.6, ease: "power2.inOut" }, t + 1.25);
        t += 1.9;
      } else {
        t += 1;
      }
    });
    bookTl.to({}, { duration: 0.6 });
    return () => { leaves.forEach((l, i) => { l.style.zIndex = 10 + N - i; l.style.removeProperty("--shade"); }); };
  }
  // created first so the later pins measure against it
  gsap.matchMedia()
    .add("(min-width: 761px)", () => buildBook(false))
    .add("(max-width: 760px)", () => buildBook(true));

  // mouse tilt while the album is still closed
  if (fine && !reduce) {
    const tx = gsap.quickTo(book, "rotationY", { duration: 1, ease: "power3" });
    const ty = gsap.quickTo(book, "rotationX", { duration: 1, ease: "power3" });
    stage.addEventListener("pointermove", (e) => {
      const k = bookTl ? Math.max(0, 1 - bookTl.progress() * 8) : 1;
      tx(((e.clientX / innerWidth) - 0.5) * 16 * k);
      ty(-((e.clientY / innerHeight) - 0.5) * 10 * k);
    });
  }

  /* ------------------------------------------------------------ loader + intro */
  function intro() {
    const heroBits = $$("[data-hero]");
    const tl = gsap.timeline();
    tl.from(".ht-in", { yPercent: 110, duration: 1.4, stagger: 0.12, ease: "expo.out" }, 0)
      .from(heroBits.filter((el) => !el.classList.contains("ht-in")), { opacity: 0, y: 24, duration: 1.2, stagger: 0.1, ease: "power3.out" }, 0.3)
      .from(book, { opacity: 0, rotationY: -35, z: -300, duration: 2, ease: "expo.out" }, 0.1);
    return tl;
  }

  function startLoader() {
    const loader = $(".loader");
    const count = $(".loader-count");
    const bar = $(".loader-bar b");
    const text = $(".mono-draw text");
    if (reduce) {
      loader.remove();
      document.body.classList.remove("is-loading");
      return;
    }
    const imgs = $$(".book img, .loupe-img > img").slice(0, 8).map((im) => im.currentSrc || im.src);
    let loaded = 0;
    const state = { p: 0 };
    const done = Promise.all(
      imgs.map(
        (src) =>
          new Promise((res) => {
            const im = new Image();
            im.onload = im.onerror = () => { loaded++; res(); };
            im.src = src;
          })
      )
    );
    const draw = gsap.timeline();
    draw.to(text, { strokeDashoffset: 0, duration: 2.2, ease: "power2.inOut" })
      .to(text, { fillOpacity: 1, duration: 0.8, ease: "power1.out" }, 1.6);
    const tick = gsap.to(state, {
      p: 100, duration: 2.6, ease: "power1.inOut",
      onUpdate() {
        const real = (loaded / imgs.length) * 100;
        const v = Math.min(state.p, real + 8);
        count.textContent = String(Math.round(v)).padStart(2, "0");
        bar.style.transform = `scaleX(${v / 100})`;
      },
    });
    Promise.all([done, document.fonts.ready, new Promise((r) => tick.eventCallback("onComplete", r))]).then(() => {
      count.textContent = "100";
      bar.style.transform = "scaleX(1)";
      const out = gsap.timeline({
        delay: 0.35,
        onComplete: () => {
          loader.remove();
          document.body.classList.remove("is-loading");
          lenis && lenis.start();
        },
      });
      out.to(".loader-in", { opacity: 0, scale: 0.96, duration: 0.6, ease: "power2.in" })
        .to(".door-l", { xPercent: -101, duration: 1.6, ease: "expo.inOut" }, 0.35)
        .to(".door-r", { xPercent: 101, duration: 1.6, ease: "expo.inOut" }, 0.35)
        .add(intro, 0.75);
    });
  }
  startLoader();

  /* ------------------------------------------------------------ reveals */
  if (!reduce) {
    gsap.set("[data-reveal]", { opacity: 0, y: 40 });
    ScrollTrigger.batch("[data-reveal]", {
      start: "top 88%",
      once: true,
      onEnter: (els) => gsap.to(els, { opacity: 1, y: 0, duration: 1.3, stagger: 0.09, ease: "expo.out" }),
    });
    gsap.from(".big-date span", {
      yPercent: 40, rotationX: -60, transformOrigin: "50% 100%", duration: 1.6, stagger: 0.12, ease: "expo.out",
      scrollTrigger: { trigger: ".big-date", start: "top 80%", once: true },
    });
  }

  /* ------------------------------------------------------------ jeweller's loupe */
  (function loupe() {
    const box = $(".loupe-img");
    const img = $("img", box);
    const lens = $(".loupe", box);
    const glass = $(".loupe-lens", box);
    const dots = $$(".spot-dot", box);
    const items = $$(".hotlist button");
    const Z = 2.6;
    const pos = { x: 0.5, y: 0.3 };
    let pinned = -1;

    const paint = () => {
      const W = box.clientWidth;
      const H = box.clientHeight;
      const L = lens.offsetWidth;
      const px = pos.x * W;
      const py = pos.y * H;
      lens.style.transform = `translate(${px}px, ${py}px)`;
      glass.style.backgroundImage = `url("${img.currentSrc || img.src}")`;
      glass.style.backgroundSize = `${W * Z}px ${H * Z}px`;
      glass.style.backgroundPosition = `${-(px * Z - L / 2)}px ${-(py * Z - L / 2)}px`;
    };
    const show = (on) => lens.classList.toggle("on", on);
    const mark = (i) => {
      pinned = i;
      dots.forEach((d) => d.classList.toggle("on", +d.dataset.spot === i));
      items.forEach((b) => b.classList.toggle("on", +b.dataset.spot === i));
    };
    const goTo = (i) => {
      const d = dots[i];
      const tx = parseFloat(d.style.getPropertyValue("--x")) / 100;
      const ty = parseFloat(d.style.getPropertyValue("--y")) / 100;
      mark(i);
      show(true);
      gsap.to(pos, { x: tx, y: ty, duration: reduce ? 0 : 0.9, ease: "expo.out", onUpdate: paint });
    };

    box.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      const r = box.getBoundingClientRect();
      gsap.to(pos, {
        x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height,
        duration: 0.35, ease: "power3.out", overwrite: true, onUpdate: paint,
      });
      mark(-1);
      show(true);
    });
    box.addEventListener("pointerleave", () => { if (pinned < 0) show(false); });
    dots.forEach((d) => d.addEventListener("click", () => goTo(+d.dataset.spot)));
    items.forEach((b) => {
      b.addEventListener("click", () => goTo(+b.dataset.spot));
      b.addEventListener("pointerenter", () => goTo(+b.dataset.spot));
    });
    addEventListener("resize", paint);
    paint();
  })();

  /* ------------------------------------------------------------ in between: horizontal */
  gsap.matchMedia().add("(min-width: 761px)", () => {
    const track = $(".bt-track");
    const dist = () => track.scrollWidth - innerWidth;
    const slide = gsap.to(track, {
      x: () => -dist(),
      ease: "none",
      scrollTrigger: {
        trigger: ".between",
        start: "top top",
        end: () => `+=${dist()}`,
        pin: true,
        scrub: 1,
        invalidateOnRefresh: true,
      },
    });
    $$(".gild-in img").forEach((im) =>
      gsap.fromTo(
        im,
        { xPercent: -7 },
        {
          xPercent: 7,
          ease: "none",
          scrollTrigger: { trigger: im.closest(".gild"), containerAnimation: slide, start: "left right", end: "right left", scrub: true },
        }
      )
    );
  });

  /* ------------------------------------------------------------ in the round: 3D ring */
  (function ringFn() {
    const stageEl = $(".ring-stage");
    const ring = $(".ring");
    const figs = $$("figure", ring);
    const now = $(".ring-now");
    const step = 360 / figs.length;
    let angle = 0;
    let vel = reduce ? 0 : -0.12;
    let drag = null;
    let visible = false;
    let lastScroll = scrollY;

    new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(stageEl);

    const render = () => {
      ring.style.transform = `translateZ(calc(var(--r) * -1)) rotateX(-6deg) rotateY(${angle}deg)`;
      const front = (((Math.round(-angle / step) % figs.length) + figs.length) % figs.length);
      const cap = $("img", figs[front]).dataset.cap;
      if (now.textContent !== cap) now.textContent = cap;
      figs.forEach((f, i) => {
        let d = Math.abs((((i * step + angle) % 360) + 360) % 360);
        d = Math.min(d, 360 - d);
        f.style.opacity = (1 - (d / 180) * 0.75).toFixed(3);
      });
    };
    render();

    gsap.ticker.add(() => {
      if (!visible || drag) return;
      const sv = scrollY - lastScroll;
      lastScroll = scrollY;
      if (!reduce) vel += sv * 0.004;
      angle += vel;
      vel += ((reduce ? 0 : -0.12) - vel) * 0.03;
      render();
    });

    stageEl.addEventListener("pointerdown", (e) => {
      drag = { x: e.clientX, a: angle, t: performance.now(), last: e.clientX };
      stageEl.setPointerCapture(e.pointerId);
    });
    stageEl.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      vel = (e.clientX - drag.last) * 0.25;
      drag.last = e.clientX;
      angle = drag.a + dx * 0.3;
      render();
    });
    const end = () => (drag = null);
    stageEl.addEventListener("pointerup", end);
    stageEl.addEventListener("pointercancel", end);
    stageEl.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const target = Math.round(angle / step) * step + (e.key === "ArrowLeft" ? step : -step);
      vel = 0;
      gsap.to({ a: angle }, { a: target, duration: 0.8, ease: "expo.out", onUpdate() { angle = this.targets()[0].a; render(); } });
    });
  })();

  /* ------------------------------------------------------------ quote: word by word */
  (function quote() {
    const p = $(".q-words");
    const walk = (node) => {
      [...node.childNodes].forEach((n) => {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach((t) => {
            if (!t) return;
            if (/^\s+$/.test(t)) frag.appendChild(document.createTextNode(t));
            else { const s = document.createElement("span"); s.className = "w"; s.textContent = t; frag.appendChild(s); }
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1 && !n.classList.contains("foil")) walk(n);
        else if (n.nodeType === 1) n.classList.add("w");
      });
    };
    walk(p);
    if (reduce) return;
    gsap.fromTo($$(".w", p), { opacity: 0.12 }, {
      opacity: 1, stagger: 0.1, ease: "none",
      scrollTrigger: { trigger: ".quote", start: "top 75%", end: "bottom 70%", scrub: true },
    });
  })();

  /* ------------------------------------------------------------ countdown to 9 June (IST) */
  (function countdown() {
    const d = $(".cd-d"), h = $(".cd-h"), m = $(".cd-m"), s = $(".cd-s");
    const pad = (n, l = 2) => String(n).padStart(l, "0");
    const next = () => {
      const now = new Date();
      let t = Date.UTC(now.getUTCFullYear(), 5, 8, 18, 30); // 9 June 00:00 IST
      if (t <= now.getTime()) t = Date.UTC(now.getUTCFullYear() + 1, 5, 8, 18, 30);
      return t;
    };
    const tick = () => {
      let diff = Math.max(0, next() - Date.now()) / 1000;
      const dd = Math.floor(diff / 86400); diff -= dd * 86400;
      const hh = Math.floor(diff / 3600); diff -= hh * 3600;
      const mm = Math.floor(diff / 60);
      const ss = Math.floor(diff - mm * 60);
      d.textContent = pad(dd, 3); h.textContent = pad(hh); m.textContent = pad(mm); s.textContent = pad(ss);
    };
    tick();
    setInterval(tick, 1000);
  })();

  /* ------------------------------------------------------------ foil card tilt */
  (function card() {
    const st = $(".card-stage");
    const c = $(".card");
    const move = (x, y) => {
      c.style.setProperty("--ry", `${(x - 0.5) * 18}deg`);
      c.style.setProperty("--rx", `${-(y - 0.5) * 14}deg`);
      c.style.setProperty("--mx", `${x * 100}%`);
      c.style.setProperty("--my", `${y * 100}%`);
    };
    st.addEventListener("pointermove", (e) => {
      const r = c.getBoundingClientRect();
      move(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)));
    });
    st.addEventListener("pointerleave", () => move(0.5, 0.5));
    if (!reduce && !fine) {
      // touch screens: a slow idle sway so the foil still catches the light
      const o = { t: 0 };
      gsap.to(o, { t: Math.PI * 2, duration: 8, repeat: -1, ease: "none", onUpdate: () => move(0.5 + Math.sin(o.t) * 0.35, 0.5 + Math.cos(o.t) * 0.25) });
    }
  })();

  addEventListener("load", () => ScrollTrigger.refresh());
})();
