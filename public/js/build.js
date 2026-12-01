/* ==========================================================================
   Agent build engine
   --------------------------------------------------------------------------
   Every element marked with data-b inside a "scene" is built in front of the
   visitor by a crew of fake cursors ("agents"): guides draw in, dashed
   skeleton boxes appear with their size labels, then each agent performs the
   element's build behaviour:

     type    agent types the text character by character
     scan    a scanline sweeps down and reveals the image
     stroke  agent drags across to reveal outlined text
     count   agent clicks, number counts up
     line    agent drags a rule from left to right
     fade    agent clicks, element fades/slides in (default)

   data-o sets the order (lower first), data-label names the skeleton box.
   ========================================================================== */
(function () {
  "use strict";

  // deterministic pseudo random, so every replay looks the same
  const rand = (i, salt = 1) => (((43758.5453 * Math.sin(91.7 * i + 13.1 * salt)) % 1) + 1) % 1;

  // build targets that belong to this scene (not to a nested scene)
  function targets(scene) {
    return [...scene.querySelectorAll("[data-b]")]
      .filter((el) => el.closest("[data-scene]") === scene)
      .map((el, i) => ({ el, o: el.dataset.o ? +el.dataset.o : 1000 + i }))
      .sort((a, b) => a.o - b.o)
      .map((t) => t.el);
  }

  const CURSOR =
    '<span class="ripple"></span><svg viewBox="0 0 24 24" width="16" height="16"><path d="M4 2.5l15 8.2-6.6 1.6-3.1 6.9z"/></svg>';

  /** Hide everything so the agents can build it. */
  function prepare(scene) {
    targets(scene).forEach((el) => {
      const b = el.dataset.b;
      if (b === "type") gsap.set(el.querySelectorAll(".ch"), { opacity: 0 });
      else if (b === "scan") gsap.set(el, { clipPath: "inset(0 0 100% 0)" });
      else if (b === "stroke") gsap.set(el, { clipPath: "inset(0 100% 0 0)" });
      else if (b === "line") gsap.set(el, { scaleX: 0, transformOrigin: "0 50%" });
      else gsap.set(el, { opacity: 0 });
    });
  }

  /**
   * Build a scene.
   * opts: agents (existing elements) | count, cluster (hero intro),
   *       status (status pill element), label, layers, every, fillEvery, onDone
   */
  function buildScene(scene, opts = {}) {
    const box = scene.getBoundingClientRect();
    const W = box.width;
    const H = box.height;
    const rectOf = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height };
    };

    const els = targets(scene);
    const rects = els.map(rectOf);
    const chars = new Map(
      els.map((el) => [el, [...el.querySelectorAll(".ch")].map((c) => ({ c, b: rectOf(c) }))])
    );

    // blueprint layer
    const layer = document.createElement("div");
    layer.className = "bp bp-made";
    scene.appendChild(layer);
    const add = (cls, html = "") => {
      const d = document.createElement("div");
      d.className = cls;
      d.innerHTML = html;
      layer.appendChild(d);
      return d;
    };

    const agents =
      opts.agents ||
      Array.from({ length: opts.count || 10 }, (_, i) =>
        add(
          `agent${i % 3 === 2 ? " inv" : ""}`,
          CURSOR + (i % 2 === 0 ? `<span class="tag">agent·${String(i + 1).padStart(2, "0")}</span>` : "")
        )
      );
    const N = agents.length;

    // guides snap to element edges
    const uniq = (arr) =>
      arr.map(Math.round).sort((a, b) => a - b).filter((v, i, a) => !i || v - a[i - 1] > 24);
    const ys = uniq(rects.flatMap((r) => [r.y, r.y + r.h])).filter((v) => v > 8 && v < H - 8).slice(0, 10);
    const xs = uniq(rects.flatMap((r) => [r.x, r.x + r.w])).filter((v) => v > 8 && v < W - 8).slice(0, 9);

    const hGuides = ys.map((y) => {
      const g = add("guide h");
      gsap.set(g, { y, width: W, scaleX: 0, transformOrigin: "0 50%" });
      return g;
    });
    const vGuides = xs.map((x) => {
      const g = add("guide v");
      gsap.set(g, { x, height: H, scaleY: 0, transformOrigin: "50% 0" });
      return g;
    });
    const crosses = xs
      .flatMap((x, i) => ys.filter((_, j) => (i + j) % 3 === 0).map((y) => ({ x, y })))
      .slice(0, 14)
      .map(({ x, y }) => {
        const c = add("cross", "+");
        gsap.set(c, { x, y, opacity: 0, scale: 0.4 });
        return c;
      });
    const skeletons = els.map((el, i) => {
      const r = rects[i];
      const s = add("sk", `<span>${el.dataset.label || el.dataset.b} · ${Math.round(r.w)}×${Math.round(r.h)}</span>`);
      gsap.set(s, { x: r.x, y: r.y, width: r.w, height: r.h, opacity: 0 });
      return s;
    });
    const scan = add("scanline");
    gsap.set(scan, { opacity: 0 });

    // agents wait off-stage on a big ellipse
    const vh = Math.min(H, innerHeight);
    const offstage = (i) => {
      const a = rand(i) * Math.PI * 2;
      return { x: W / 2 + Math.cos(a) * W * 0.75, y: vh / 2 + Math.sin(a) * vh * 0.85 };
    };
    agents.forEach((a, i) => gsap.set(a, { ...offstage(i), opacity: 1 }));

    const tl = gsap.timeline({
      onComplete: () => {
        layer.remove();
        opts.onDone && opts.onDone();
      },
    });

    // x and y on separate eases gives the curved, human-ish paths
    const move = (i, p, at, dur = 0.55, ease = "power3.inOut") => {
      tl.to(agents[i], { x: p.x, duration: dur, ease: "power2.inOut" }, at);
      tl.to(agents[i], { y: p.y, duration: dur, ease }, at);
    };
    const click = (i, at) => {
      const r = agents[i].querySelector(".ripple");
      if (r) tl.fromTo(r, { scale: 0.2, opacity: 0.6 }, { scale: 1, opacity: 0, duration: 0.5, ease: "power2.out" }, at);
    };

    // status pill
    const st = opts.status;
    const stText = st && st.querySelector(".st-text");
    const stBar = st && st.querySelector(".st-bar b");
    const layers = opts.layers || els.length * 7;
    const say = (t) => stText && (stText.textContent = t);
    let t0 = 0.15;

    if (st) {
      tl.call(() => {
        st.classList.remove("ok");
        say(opts.cluster ? "Scanning page…" : `Building ${opts.label || ""} · 0/${layers} layers`);
      }, undefined, 0);
      tl.fromTo(st, { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.45, ease: "power3.out" }, 0);
    }

    // hero intro: the crew huddles in the middle first ("scanning")
    if (opts.cluster) {
      agents.forEach((_, i) =>
        move(
          i,
          { x: W / 2 + (rand(i, 2) - 0.5) * 150, y: H * 0.46 + (rand(i, 3) - 0.5) * 110 },
          rand(i, 4) * 0.25,
          0.75,
          "power3.out"
        )
      );
      t0 = 0.95;
    }

    const every = opts.every ?? 0.05;
    const fillEvery = opts.fillEvery ?? 0.1;
    const tFill = t0 + 0.6 + Math.min(els.length, 14) * every;
    const counter = { v: 0 };

    if (st) {
      tl.to(
        counter,
        {
          v: layers,
          duration: tFill - t0 + els.length * fillEvery + 0.5,
          ease: "power1.inOut",
          onUpdate: () => {
            say(`${opts.cluster ? `${N} agents` : `Building ${opts.label || ""}`} · ${Math.round(counter.v)}/${layers} layers`);
            if (stBar) stBar.style.transform = `scaleX(${counter.v / layers})`;
          },
        },
        t0
      );
    }

    // 1) guides + crosses
    if (hGuides.length) tl.to(hGuides, { scaleX: 1, duration: 0.7, stagger: 0.04, ease: "power3.inOut" }, t0);
    if (vGuides.length) tl.to(vGuides, { scaleY: 1, duration: 0.7, stagger: 0.04, ease: "power3.inOut" }, t0 + 0.08);
    if (crosses.length) tl.to(crosses, { opacity: 1, scale: 1, duration: 0.3, stagger: 0.025, ease: "back.out(3)" }, t0 + 0.4);

    // 2) agents drag out a skeleton box for every element
    els.forEach((_, i) => {
      const a = i % N;
      const r = rects[i];
      const at = t0 + i * every;
      move(a, { x: r.x, y: r.y }, at, 0.45);
      tl.fromTo(
        skeletons[i],
        { opacity: 0, clipPath: "inset(0 100% 100% 0)" },
        { opacity: 1, clipPath: "inset(0 0% 0% 0)", duration: 0.38, ease: "power2.inOut" },
        at + 0.45
      );
      move(a, { x: r.x + r.w, y: r.y + r.h }, at + 0.45, 0.38, "power2.inOut");
    });
    // idle agents park on crosses
    for (let i = els.length; i < N && crosses.length; i++) {
      const c = crosses[i % crosses.length];
      move(
        i,
        { x: +gsap.getProperty(c, "x") + 6, y: +gsap.getProperty(c, "y") + 6 },
        t0 + 0.2 + (i - els.length) * 0.04,
        0.6
      );
    }

    // 3) fill: each element gets its build behaviour
    els.forEach((el, i) => {
      const a = (i + Math.ceil(N / 2)) % N;
      const r = rects[i];
      const at = tFill + i * fillEvery;
      const b = el.dataset.b;

      if (b === "type") {
        const cs = chars.get(el);
        if (!cs.length) return;
        const step = Math.min(0.045, 0.55 / cs.length);
        move(a, { x: cs[0].b.x, y: cs[0].b.y + cs[0].b.h * 0.8 }, Math.max(0, at - 0.4), 0.4);
        cs.forEach(({ c, b: cb }, k) => {
          tl.set(c, { opacity: 1 }, at + k * step);
          tl.set(agents[a], { x: cb.x + cb.w + 2, y: cb.y + cb.h * 0.8 }, at + k * step);
        });
        tl.to(skeletons[i], { opacity: 0, duration: 0.3 }, at + cs.length * step);
      } else if (b === "scan") {
        move(a, { x: r.x + r.w / 2, y: r.y }, Math.max(0, at - 0.4), 0.4);
        tl.set(scan, { x: r.x - r.w * 0.04, y: r.y, width: r.w * 1.08, opacity: 1 }, at);
        tl.to(el, { clipPath: "inset(0 0 0% 0)", duration: 1, ease: "power2.inOut" }, at);
        tl.to(scan, { y: r.y + r.h, duration: 1, ease: "power2.inOut" }, at);
        move(a, { x: r.x + r.w / 2, y: r.y + r.h * 0.92 }, at, 1, "power2.inOut");
        tl.to(scan, { opacity: 0, duration: 0.25 }, at + 1);
        tl.to(skeletons[i], { opacity: 0, duration: 0.4 }, at + 0.7);
      } else if (b === "stroke") {
        move(a, { x: r.x, y: r.y + r.h / 2 }, Math.max(0, at - 0.4), 0.4);
        tl.to(el, { clipPath: "inset(0 0% 0 0)", duration: 1.1, ease: "power2.inOut" }, at);
        move(a, { x: r.x + r.w, y: r.y + r.h / 2 }, at, 1.1, "power2.inOut");
        tl.to(skeletons[i], { opacity: 0, duration: 0.4 }, at + 0.8);
      } else if (b === "count") {
        const numEl = el.matches("[data-n]") ? el : el.querySelector("[data-n]");
        const target = +(numEl.dataset.n || 0);
        const n = { v: 0 };
        move(a, { x: r.x + r.w, y: r.y + r.h * 0.4 }, Math.max(0, at - 0.4), 0.4);
        click(a, at);
        tl.to(el, { opacity: 1, duration: 0.3 }, at);
        tl.to(
          n,
          {
            v: target,
            duration: 0.9,
            ease: "power2.out",
            onUpdate: () => {
              const v = Math.round(n.v);
              numEl.textContent =
                (numEl.dataset.pad ? String(v).padStart(+numEl.dataset.pad || 2, "0") : String(v)) +
                (numEl.dataset.suffix || "");
            },
          },
          at
        );
        tl.to(skeletons[i], { opacity: 0, duration: 0.3 }, at + 0.3);
      } else if (b === "line") {
        move(a, { x: r.x, y: r.y }, Math.max(0, at - 0.4), 0.4);
        tl.to(el, { scaleX: 1, duration: 0.6, ease: "power3.inOut" }, at);
        move(a, { x: r.x + r.w, y: r.y }, at, 0.6, "power2.inOut");
        tl.to(skeletons[i], { opacity: 0, duration: 0.3 }, at + 0.3);
      } else {
        move(a, { x: r.x + r.w / 2, y: r.y + r.h / 2 }, Math.max(0, at - 0.4), 0.4);
        click(a, at);
        tl.fromTo(
          el,
          { opacity: 0, y: 10 },
          { opacity: 1, y: 0, duration: 0.5, ease: "power3.out", clearProps: "transform" },
          at
        );
        tl.to(skeletons[i], { opacity: 0, duration: 0.3 }, at + 0.2);
      }
    });

    // 4) wrap up: guides fade, crew leaves
    const tEnd = tFill + els.length * fillEvery + 0.35;
    const guides = [...hGuides, ...vGuides];
    if (guides.length) tl.to(guides, { opacity: 0, duration: 0.5, stagger: 0.015 }, tEnd);
    if (crosses.length) tl.to(crosses, { opacity: 0, scale: 0.4, duration: 0.3, stagger: 0.012 }, tEnd);
    agents.forEach((_, i) => move(i, offstage(i + 7), tEnd + 0.05 + rand(i, 5) * 0.25, 0.7, "power2.in"));

    if (st) {
      tl.call(() => {
        say(opts.cluster ? `Built in ${(tEnd + 0.3).toFixed(1)}s · ${layers} layers` : `Built ${opts.label || ""} · ${layers} layers`);
        if (stBar) stBar.style.transform = "scaleX(1)";
        st.classList.add("ok");
      }, undefined, tEnd + 0.15);
      tl.to(st, { opacity: 0, y: 12, duration: 0.45 }, tEnd + 1.3);
    }
    tl.to({}, { duration: 0.1 }, tEnd + 1.4);

    return { tl, layer, tEnd };
  }

  window.AgentBuild = { prepare, buildScene, targets };
})();
