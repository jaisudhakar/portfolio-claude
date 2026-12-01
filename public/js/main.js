/* ==========================================================================
   Page controller
   ========================================================================== */
(function () {
  "use strict";

  const { prepare, buildScene } = window.AgentBuild;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = matchMedia("(pointer: fine)").matches;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  gsap.registerPlugin(ScrollTrigger, Flip);

  // Every [data-build] block is its own scene for the agents.
  $$("[data-build]").forEach((el) => el.setAttribute("data-scene", ""));

  /* ------------------------------------------------------------ smooth scroll */
  let lenis = null;
  if (!reduce && window.Lenis) {
    lenis = new Lenis({ lerp: 0.09 });
    window.__lenis = lenis;
    lenis.on("scroll", ScrollTrigger.update);
    gsap.ticker.add((t) => lenis.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
  }
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    const href = a && a.getAttribute("href");
    if (!a || !href || href === "#") {
      if (a && href === "#") {
        e.preventDefault();
        lenis ? lenis.scrollTo(0, { duration: 1.4 }) : scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
      }
      return;
    }
    const target = $(href);
    if (!target) return;
    e.preventDefault();
    if (lenis) lenis.scrollTo(target, { offset: -20, duration: 1.4 });
    else target.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
    history.replaceState(null, "", href);
  });

  /* ------------------------------------------------------------ pill nav */
  const pill = $(".pill-nav");
  const onScrollNav = () => {
    const on = scrollY > innerHeight * 0.85;
    pill.classList.toggle("on", on);
    pill.setAttribute("aria-hidden", String(!on));
    $$("a", pill).forEach((a) => (a.tabIndex = on ? 0 : -1));
  };
  onScrollNav();
  addEventListener("scroll", onScrollNav, { passive: true });

  /* ------------------------------------------------------------ hero */
  const hero = $(".hero");
  const board = $(".board", hero);
  const replay = $(".replay", hero);

  function fitName() {
    const name = $(".name", hero);
    const copy = $(".copy", hero);
    name.style.fontSize = "";
    const widest = Math.max(...[...name.children].map((c) => c.scrollWidth));
    if (widest > copy.clientWidth) {
      name.style.fontSize = `${(parseFloat(getComputedStyle(name).fontSize) * copy.clientWidth) / widest}px`;
    }
  }

  // live frame size in the Layers + Inspector panels
  new ResizeObserver(([entry]) => {
    const w = Math.round(entry.contentRect.width);
    const h = Math.round(entry.contentRect.height);
    $(".js-size", hero).textContent = `${w}×${h}`;
    $(".js-w", hero).textContent = w;
    $(".js-h", hero).textContent = h;
    fitName();
  }).observe(board);

  let heroCtx = null;
  let heroLayer = null;
  function runHero() {
    hero.classList.remove("is-done");
    replay.classList.remove("on");
    fitName();
    heroCtx = gsap.context(() => {
      prepare(hero);
      hero.classList.remove("pre");
      gsap.fromTo(".bg-grid", { opacity: 0 }, { opacity: 1, duration: 1.2, delay: 0.2 });
      heroLayer = buildScene(hero, {
        agents: $$(".agent", hero),
        cluster: true,
        status: $(".hero > .status"),
        layers: 312,
        every: 0.05,
        fillEvery: 0.11,
        onDone: () => {
          hero.classList.add("is-done");
          replay.classList.add("on");
        },
      }).layer;
    }, hero);
  }

  if (reduce) {
    hero.classList.remove("pre");
    hero.classList.add("is-done");
  } else {
    document.fonts.ready.then(runHero);
    replay.addEventListener("click", () => {
      heroCtx && heroCtx.revert();
      heroLayer && heroLayer.remove();
      requestAnimationFrame(runHero);
    });
  }

  /* ------------------------------------------------------------ section builds */
  const secStatus = $(".sec-status");
  const isShown = (el) => el.offsetParent !== null || getComputedStyle(el).position === "fixed";
  const builds = new Map(); // el -> { ctx, st, built }

  function watchBuild(el) {
    const ctx = gsap.context(() => prepare(el), el);
    const rec = { ctx, built: false, st: null };
    rec.st = ScrollTrigger.create({
      trigger: el,
      start: el.dataset.start || "top 72%",
      onEnter: () => {
        if (rec.built || !isShown(el)) return;
        rec.built = true;
        rec.st.kill();
        ctx.add(() => {
          buildScene(el, {
            label: el.dataset.build,
            count: +(el.dataset.count || 10),
            status: secStatus,
          });
        });
      },
    });
    builds.set(el, rec);
  }

  // Show an element without the build (used when a filter reveals a card
  // that is already on screen).
  function skipBuild(el) {
    const rec = builds.get(el);
    if (!rec || rec.built) return;
    rec.built = true;
    rec.st.kill();
    rec.ctx.revert();
  }

  if (!reduce) {
    document.fonts.ready.then(() => {
      $$("[data-build]").forEach(watchBuild);
      ScrollTrigger.refresh();
    });
  }

  /* ------------------------------------------------------------ work filters */
  const grid = $(".wk-grid");
  const cards = $$(".wk-card", grid);
  const tabs = $$(".filters button");

  function layoutCards(key) {
    let shown = 0;
    cards.forEach((c) => {
      const match = key === "featured" ? c.hasAttribute("data-featured") : c.dataset.group === key;
      c.hidden = !match;
      if (match) {
        c.classList.toggle("wide", shown % 3 === 0);
        shown++;
      }
    });
  }
  layoutCards("featured");

  tabs.forEach((btn) =>
    btn.addEventListener("click", () => {
      if (btn.getAttribute("aria-selected") === "true") return;
      tabs.forEach((t) => t.setAttribute("aria-selected", String(t === btn)));
      const state = Flip.getState(cards, { props: "opacity" });
      layoutCards(btn.dataset.filter);
      if (reduce) return ScrollTrigger.refresh();
      Flip.from(state, {
        duration: 0.7,
        ease: "power3.inOut",
        absolute: true,
        onEnter: (els) => gsap.fromTo(els, { opacity: 0, scale: 0.94 }, { opacity: 1, scale: 1, duration: 0.5 }),
        onLeave: (els) => gsap.to(els, { opacity: 0, scale: 0.94, duration: 0.3 }),
        onComplete: () => {
          ScrollTrigger.refresh();
          // cards revealed inside the viewport skip the build, the rest wait for scroll
          cards.forEach((c) => {
            if (c.hidden) return;
            const r = c.getBoundingClientRect();
            if (r.top < innerHeight * 0.8) skipBuild(c);
          });
        },
      });
    })
  );

  // "Open live ↗" chip follows the mouse over a card image
  if (finePointer) {
    $$(".wk-media").forEach((m) => {
      const chip = $(".wk-chip", m);
      const pos = (e) => {
        const r = m.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
      };
      m.addEventListener("pointerenter", (e) => gsap.set(chip, { ...pos(e), xPercent: -50, yPercent: -50 }));
      m.addEventListener("pointermove", (e) =>
        gsap.to(chip, { ...pos(e), duration: 0.3, ease: "power3.out", overwrite: true })
      );
    });
  }

  /* ------------------------------------------------------------ process: pinned horizontal track */
  const proc = $(".process");
  gsap.matchMedia().add("(min-width: 761px)", () => {
    const track = $(".pr-track", proc);
    const dist = () => track.scrollWidth - innerWidth + 120;
    gsap
      .timeline({
        scrollTrigger: {
          trigger: proc,
          start: "top top",
          end: () => `+=${dist()}`,
          pin: true,
          scrub: 1,
          invalidateOnRefresh: true,
        },
      })
      .to(track, { x: () => -dist(), ease: "none" }, 0)
      .to(".pr-bar b", { scaleX: 1, ease: "none" }, 0);
  });

  /* ------------------------------------------------------------ why carousel */
  const whyData = JSON.parse($("#why-data").textContent);
  const qText = $(".q-text");
  const qWho = $(".q-who b");
  const qCount = $(".q-count");
  let qi = 0;
  let qTimer = null;
  const pad = (n) => String(n).padStart(2, "0");

  function renderWhy(animate) {
    const item = whyData[qi];
    const words = item.text.split(" ");
    qText.innerHTML =
      "“" +
      words.map((w, i) => `<span class="qw">${w}${i < words.length - 1 ? " " : "”"}</span>`).join("");
    qWho.textContent = item.who;
    qCount.textContent = `${pad(qi + 1)} / ${pad(whyData.length)}`;
    if (animate && !reduce) {
      gsap.fromTo($$(".qw", qText), { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.5, stagger: 0.025, ease: "power3.out" });
    }
    clearTimeout(qTimer);
    if (!reduce) qTimer = setTimeout(() => step(1), 8000);
  }
  function step(d) {
    qi = (qi + d + whyData.length) % whyData.length;
    renderWhy(true);
  }
  $$(".q-nav button").forEach((b) => b.addEventListener("click", () => step(+b.dataset.dir)));
  renderWhy(false);

  /* ------------------------------------------------------------ FAQ accordion */
  $$(".fq-q").forEach((btn) => {
    const panel = document.getElementById(btn.getAttribute("aria-controls"));
    btn.addEventListener("click", () => {
      const open = btn.getAttribute("aria-expanded") === "true";
      btn.setAttribute("aria-expanded", String(!open));
      if (open) {
        gsap.to(panel, {
          height: 0,
          duration: reduce ? 0 : 0.45,
          ease: "power3.inOut",
          onComplete: () => {
            panel.hidden = true;
            gsap.set(panel, { clearProps: "height" });
            ScrollTrigger.refresh();
          },
        });
      } else {
        panel.hidden = false;
        gsap.fromTo(
          panel,
          { height: 0 },
          { height: "auto", duration: reduce ? 0 : 0.5, ease: "power3.out", onComplete: () => ScrollTrigger.refresh() }
        );
      }
    });
  });

  /* ------------------------------------------------------------ contact */
  const contact = $(".contact");
  if (!reduce) {
    $$(".ct-big .fill", contact).forEach((el, i) =>
      gsap.fromTo(
        el,
        { clipPath: "inset(0 100% 0 0)" },
        {
          clipPath: "inset(0 0% 0 0)",
          ease: "none",
          scrollTrigger: {
            trigger: contact,
            start: i ? "top 55%" : "top 70%",
            end: i ? "top 15%" : "top 30%",
            scrub: true,
          },
        }
      )
    );
  }

  const clock = $(".ct-time");
  const clockOut = $("span", clock);
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: clock.dataset.zone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const tick = () => (clockOut.textContent = fmt.format(new Date()));
  tick();
  setInterval(tick, 1000);

  const copyBtn = $(".ct-copy[data-email]");
  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(copyBtn.dataset.email);
    } catch (_) {
      /* clipboard blocked: the mailto link still works */
    }
    copyBtn.textContent = "Copied ✓";
    setTimeout(() => (copyBtn.textContent = "Copy email"), 1800);
  });

  // free audit form (FormSubmit AJAX endpoint)
  const form = $("#audit");
  const msg = $(".au-msg", form);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fields = $$("input[required], textarea[required]", form);
    let ok = true;
    fields.forEach((f) => {
      const bad = !f.value.trim() || (f.type === "email" && !/^\S+@\S+\.\S+$/.test(f.value));
      f.classList.toggle("invalid", bad);
      if (bad) ok = false;
    });
    if (!ok) {
      msg.className = "au-msg err";
      msg.textContent = "Please fill in your name, a valid email and what you need.";
      return;
    }
    const btn = $("button[type=submit]", form);
    btn.disabled = true;
    msg.className = "au-msg";
    msg.textContent = "Sending…";
    const data = Object.fromEntries(new FormData(form));
    data._subject = "Free Shopify store audit request";
    data._template = "table";
    try {
      const res = await fetch(form.dataset.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error(res.status);
      form.reset();
      msg.className = "au-msg ok";
      msg.textContent = "Thanks! I'll reply by email within 24 hours.";
    } catch (_) {
      msg.className = "au-msg err";
      msg.textContent = "Couldn't send. Please email or WhatsApp me instead.";
    } finally {
      btn.disabled = false;
    }
  });

  /* ------------------------------------------------------------ "You" selection box */
  if (finePointer) {
    const you = $(".you");
    let cur = null;
    const place = (instant) => {
      if (!cur) return;
      const r = cur.getBoundingClientRect();
      const box = { x: r.left - 5, y: r.top - 5, width: r.width + 10, height: r.height + 10 };
      instant ? gsap.set(you, box) : gsap.to(you, { ...box, duration: 0.3, ease: "power3.out", overwrite: true });
      you.dataset.label = `${cur.dataset.label} · ${Math.round(r.width)}×${Math.round(r.height)}`;
    };
    document.addEventListener("pointerover", (e) => {
      const el = e.target.closest("[data-label]");
      const heroBusy = !!$(".hero:not(.is-done)") && el && el.closest(".hero");
      if (!el || heroBusy || el.closest(".bp")) {
        cur = null;
        you.classList.remove("on");
        return;
      }
      const first = !you.classList.contains("on");
      cur = el;
      place(first);
      you.classList.add("on");
    });
    document.documentElement.addEventListener("pointerleave", () => {
      cur = null;
      you.classList.remove("on");
    });
    addEventListener("scroll", () => place(true), { passive: true });
  }
})();
