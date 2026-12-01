// Generates public/index.html from src/content.mjs.
// Usage: node build.mjs
import { writeFileSync } from "node:fs";
import {
  SITE, STACK, FILTERS, WORK, SERVICES, STEPS, ABOUT, WHY, FAQ, CONTACT,
} from "./src/content.mjs";

const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

// Split text into per-character spans so the agents can "type" it.
const T = (s) =>
  [...String(s)].map((c) => (c === " " ? " " : `<span class="ch">${esc(c)}</span>`)).join("");

const attrs = (o) =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined && v !== false && v !== null)
    .map(([k, v]) => (v === true ? k : `${k}="${esc(v)}"`))
    .join(" ");

// data-b = build behaviour, data-label = blueprint label, data-o = order
const B = (b, label, o) => attrs({ "data-b": b, "data-label": label, "data-o": o });

const pad2 = (n) => String(n).padStart(2, "0");
const ext = (href) => (href && /^https?:/.test(href) ? ' target="_blank" rel="noopener"' : "");

const cursorSvg = `<svg viewBox="0 0 24 24" width="16" height="16"><path d="M4 2.5l15 8.2-6.6 1.6-3.1 6.9z"/></svg>`;

// ---------------------------------------------------------------- hero
const heroLayers = [
  ["T", "Hello"], ["T", "Name · H1"], ["T", "Role"], ["¶", "Intro"],
  ["▭", "Buttons"], ["▣", "Portrait"], ["#", "Numbers"],
];
const pageLayers = [
  ["Stack", ""], ["Work", "#work"], ["Services", "#services"], ["Process", "#process"],
  ["About", "#about"], ["Why me", ""], ["FAQ", "#faq"], ["Contact", "#contact"],
];

const hero = `
<section class="hero pre" data-scene aria-label="${esc(SITE.name.join(" "))}, ${esc(SITE.role)}">
  <header class="nav">
    <a class="logo" href="#" ${B("type", "Logo", 5)}>${T(SITE.logo)}</a>
    <span class="file" ${B("type", "File", 6)}>${T(SITE.file)}</span>
    <nav class="links" ${B("fade", `Nav · ${SITE.nav.length} links`, 7)}>
      ${SITE.nav.map(([l, h]) => `<a href="${h}">${esc(l)}</a>`).join("")}
    </nav>
    <a class="talk" href="#contact" ${B("fade", "Button", 8)}>${esc(SITE.talk)} <span aria-hidden="true">↗</span></a>
  </header>

  <aside class="panel layers" aria-label="Layers">
    <p class="pn-h"><span>Layers</span><span>${heroLayers.length + pageLayers.length + 1}</span></p>
    <ul>
      <li class="ly frame" ${B("fade", "Layer", 15)}><i>#</i>Hero<em class="js-size">0×0</em></li>
      ${heroLayers.map(([i, l], k) => `<li class="ly sub${k === 1 ? " on" : ""}" ${B("fade", "Layer", 15)}><i>${i}</i>${esc(l)}</li>`).join("\n      ")}
      ${pageLayers.map(([l, h]) => `<li class="ly frame shut" ${B("fade", "Layer", 16)}>${h ? `<a href="${h}"><i>#</i>${esc(l)}</a>` : `<span><i>#</i>${esc(l)}</span>`}</li>`).join("\n      ")}
    </ul>
  </aside>

  <div class="stage">
    <div class="ruler rx" aria-hidden="true">${Array.from({ length: 16 }, (_, i) => `<span style="left:${i * 100}px">${i * 100}</span>`).join("")}</div>
    <div class="ruler ry" aria-hidden="true">${Array.from({ length: 10 }, (_, i) => `<span style="top:${i * 100}px">${i * 100}</span>`).join("")}</div>
    <div class="board">
      <span class="board-tag" aria-hidden="true">Hero — <span class="on-d">Desktop</span><span class="on-m">Mobile</span></span>
      <div class="bg-grid" aria-hidden="true"></div>
      <div class="portrait" ${B("scan", "Image · 3:4", 3)}>
        <img src="${SITE.portrait}" alt="${esc(SITE.portraitAlt)}" width="360" height="360">
      </div>
      <div class="copy">
        <p class="hello" ${B("type", "Text", 4)}>${T(SITE.hello)}</p>
        <h1 class="name" aria-label="${esc(SITE.name.join(" "))}">
          <span class="n1" ${B("type", "H1", 1)}>${T(SITE.name[0])}</span>
          <span class="n2" ${B("type", "H1", 2)}>${T(SITE.name[1])}</span>
        </h1>
        <p class="role" ${B("type", "Label", 9)}>${T(SITE.role)}</p>
        <p class="intro" ${B("fade", "Paragraph", 10)}>${esc(SITE.intro)}</p>
        <div class="ctas" ${B("fade", "Buttons", 11)}>
          <a class="btn" href="${SITE.primary.href}">${esc(SITE.primary.label)} <span aria-hidden="true">→</span></a>
          <a class="link" href="${SITE.secondary.href}">${esc(SITE.secondary.label)}</a>
        </div>
      </div>
    </div>
  </div>

  <aside class="panel inspect" aria-label="Inspector">
    <p class="pn-h"><span>Inspector</span><span>Design</span></p>
    <div class="grp frame-grp" ${B("fade", "Frame", 13)}>
      <p class="g-h">Frame</p>
      <div class="fields">
        <span><i>W</i><b class="js-w">0</b></span><span><i>H</i><b class="js-h">0</b></span>
        <span><i>X</i>0</span><span><i>Y</i>0</span>
      </div>
      <p class="fill-row"><b></b>#050505<em>100%</em></p>
    </div>
    <div class="grp">
      <p class="g-h">Numbers</p>
      <ul class="stats">
        ${SITE.stats.map((s) => `<li ${B("count", "Stat", 12)}><b data-n="${s.value}" data-suffix="${esc(s.suffix)}" data-pad="${s.pad ? 2 : ""}">${s.pad ? pad2(s.value) : s.value}${esc(s.suffix)}</b><span>${esc(s.label)}</span></li>`).join("\n        ")}
      </ul>
    </div>
    <div class="grp">
      <p class="g-h">Status</p>
      <span class="avail" ${B("fade", "Badge", 14)}><i></i>${esc(SITE.available)}</span>
    </div>
  </aside>

  <footer class="foot">
    <span class="coords" ${B("type", "Meta", 17)}>${T(SITE.coords)}</span>
    <span class="scroll" ${B("fade", "Hint", 18)}>Scroll ↓</span>
    <span class="ver" ${B("type", "Meta", 19)}>${T(`100% · ${SITE.version}`)}</span>
  </footer>

  <div class="agents" aria-hidden="true">
    ${Array.from({ length: SITE.agents }, (_, i) => `<div class="agent${i % 3 === 2 ? " inv" : ""}"><span class="ripple"></span>${cursorSvg}${i % 2 === 0 ? `<span class="tag">agent·${pad2(i + 1)}</span>` : ""}</div>`).join("\n    ")}
  </div>
  <div class="status" aria-live="polite"><i></i><span class="st-text">Scanning page…</span><span class="st-bar"><b></b></span></div>
  <button type="button" class="replay"><span aria-hidden="true">↺</span> Replay the build</button>
</section>`;

// ---------------------------------------------------------------- stack marquee
const stack = `
<section class="clients" data-build="Stack" data-count="6" aria-label="Tech stack">
  <p class="mono-label" ${B("type", "Label")}>${T("(01) — Stack I ship with")}</p>
  <div class="marquee" ${B("fade", `Marquee · ${STACK.length} tools`)}>
    <div class="mq-track">${[...STACK, ...STACK].map((s, i) => `<span${i >= STACK.length ? ' aria-hidden="true"' : ""}>${esc(s)}<i>✦</i></span>`).join("")}</div>
  </div>
</section>`;

// ---------------------------------------------------------------- work
const count = (key) =>
  key === "featured" ? WORK.filter((w) => w.featured).length : WORK.filter((w) => w.group === key).length;

const card = (w, i) => {
  const tag = w.href ? "a" : "div";
  const linkAttrs = w.href ? ` href="${esc(w.href)}"${ext(w.href)}` : "";
  const media = w.img
    ? `<img src="${w.img}" alt="${esc(`${w.name} — ${w.what}`)}" loading="lazy" decoding="async" width="960" height="506">`
    : `<div class="wk-stand" aria-hidden="true"><span class="ws-big">${esc(w.name)}</span><span class="ws-meta">${esc(w.kind.toUpperCase())}</span><span class="ws-what">${esc(w.tags)}</span></div>`;
  return `
    <${tag} class="wk-card" data-group="${w.group}"${w.featured ? " data-featured" : ""} data-build="${esc(w.name)}" data-count="6" data-start="top 80%"${linkAttrs}>
      <div class="wk-media">
        <div class="wk-frame" ${B("scan", "Image")}>${media}</div>
        <span class="wk-chip" aria-hidden="true"><b>${w.href ? "Open live ↗" : "Shopify app"}</b></span>
      </div>
      <div class="wk-cap">
        <span class="wk-n" ${B("type", "Index")}>${T(pad2(i + 1))}</span>
        <h3 ${B("type", "H3")}>${T(w.name)}</h3>
        <p ${B("fade", "Text")}>${esc(w.what)}</p>
        <span class="wk-meta" ${B("type", "Meta")}>${T(`${w.kind} · ${w.tags}`)}</span>
      </div>
    </${tag}>`;
};

const work = `
<section class="work" id="work" aria-label="Selected work">
  <div class="wk-head" data-build="Work" data-count="8">
    <p class="mono-label" ${B("type", "Label")}>${T("(02) — Selected work")}</p>
    <h2 class="sec-title" aria-label="Stores that sell."><span class="st-a" ${B("type", "H2")}>${T("Stores that")}</span> <span class="st-b" ${B("stroke", "H2 · outline")}>sell.</span></h2>
    <div class="filters" role="tablist" aria-label="Filter the work" ${B("fade", `Filters · ${FILTERS.length}`)}>
      ${FILTERS.map((f, i) => `<button type="button" role="tab" data-filter="${f.key}" aria-selected="${i === 0}">${esc(f.label)}<sup>${count(f.key)}</sup></button>`).join("\n      ")}
    </div>
  </div>
  <div class="wk-grid">${WORK.map(card).join("")}
  </div>
</section>`;

// ---------------------------------------------------------------- services (recognition layout)
const services = `
<section class="recog" id="services" data-build="Services" data-count="12" aria-label="Services">
  <div class="rc-left">
    <p class="mono-label" ${B("type", "Label")}>${T("(03) — Services")}</p>
    <h2 class="rc-title" aria-label="${esc(SERVICES.title.join(" "))}">
      <span class="rc-t1" ${B("type", "H2")}>${T(SERVICES.title[0])}</span>
      <span class="rc-t2" ${B("stroke", "H2 · outline")}>${esc(SERVICES.title[1])}</span>
    </h2>
    <p class="rc-line-text" ${B("fade", "Text")}>${esc(SERVICES.line)}</p>
    <p class="rc-num" ${B("count", "Counter")} aria-label="${SERVICES.total} services"><b data-n="${SERVICES.total}" data-pad="2">${pad2(SERVICES.total)}</b><span>Services</span></p>
  </div>
  <ol class="rc-list">
    ${SERVICES.list.map((s) => `<li class="rc-row">
      <span class="rc-line" ${B("line", "Rule")} aria-hidden="true"></span>
      <span class="rc-cell rc-year" ${B("type", "Index")}>${T(s.n)}</span>
      <span class="rc-cell rc-award" ${B("fade", "Service")}><b>${esc(s.title)}</b><small>${esc(s.text)}</small></span>
      <span class="rc-cell rc-proj" ${B("fade", "Tag")}>${esc(s.tag)} <i aria-hidden="true">↗</i></span>
    </li>`).join("\n    ")}
  </ol>
</section>`;

// ---------------------------------------------------------------- process
const process = `
<section class="process" id="process" aria-label="How I work">
  <div class="pr-head" data-build="Process" data-count="6">
    <p class="mono-label" ${B("type", "Label")}>${T("(04) — Process")}</p>
    <h2 class="sec-title" aria-label="First call to launch."><span class="st-a" ${B("type", "H2")}>${T("First call to")}</span> <span class="st-b" ${B("stroke", "H2 · outline")}>launch.</span></h2>
    <span class="pr-bar" ${B("line", "Progress")} aria-hidden="true"><b></b></span>
  </div>
  <div class="pr-track">
    ${STEPS.map((s) => `<article class="pr-card" data-build="Step ${s.n}" data-count="5" data-start="top 75%">
      <span class="pr-n" ${B("stroke", "Number")}>${s.n}</span>
      <h3 ${B("type", "H3")}>${T(s.title)}</h3>
      <p ${B("fade", "Text")}>${esc(s.text)}</p>
      <span class="pr-out" ${B("type", "Output")}>${T(s.out)}</span>
    </article>`).join("\n    ")}
  </div>
</section>`;

// ---------------------------------------------------------------- about
const about = `
<section class="about" id="about" data-build="About" data-count="12" aria-label="About">
  <div class="ab-side">
    <p class="mono-label" ${B("type", "Label")}>${T("(05) — About")}</p>
    <div class="ab-photo" ${B("scan", "Image · 3:4")}>
      <img src="${SITE.portrait}" alt="" loading="lazy">
      <span class="ab-tag">${esc(ABOUT.tag)}</span>
    </div>
  </div>
  <div class="ab-main">
    <p class="ab-lead" ${B("fade", "Lead")}>${esc(ABOUT.lead)}</p>
    ${ABOUT.body.map((p) => `<p class="ab-body" ${B("fade", "Paragraph")}>${esc(p)}</p>`).join("\n    ")}
    <div class="ab-facts">
      ${ABOUT.facts.map(([k, v]) => `<div ${B("fade", "Fact")}><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("\n      ")}
    </div>
    <p class="mono-label ab-tl" ${B("type", "Label")}>${T("Toolkit")}</p>
    <ul class="ab-tools">
      ${ABOUT.tools.map((t) => `<li ${B("fade", "Tag")}>${esc(t)}</li>`).join("")}
    </ul>
  </div>
</section>`;

// ---------------------------------------------------------------- why (quotes layout)
const why = `
<section class="quotes" data-build="Why me" data-count="6" aria-label="Why work with me">
  <p class="mono-label" ${B("type", "Label")}>${T("(06) — Why work with me")}</p>
  <p class="q-text" ${B("fade", "Statement")} aria-live="polite">“${WHY[0].text.split(" ").map((w, i, a) => `<span class="qw">${esc(w)}${i < a.length - 1 ? " " : "”"}</span>`).join("")}</p>
  <div class="q-foot">
    <p class="q-who" ${B("fade", "Author")}><b>${esc(WHY[0].who)}</b><span>One developer, start to finish</span></p>
    <div class="q-nav" ${B("fade", "Controls")}>
      <span class="q-count">01 / ${pad2(WHY.length)}</span>
      <button type="button" aria-label="Previous reason" data-dir="-1"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
      <button type="button" aria-label="Next reason" data-dir="1"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>
    </div>
  </div>
  <script type="application/json" id="why-data">${JSON.stringify(WHY).replace(/</g, "\\u003c")}</script>
</section>`;

// ---------------------------------------------------------------- faq
const faq = `
<section class="faq" id="faq" data-build="FAQ" data-count="10" aria-label="Frequently asked questions">
  <div class="fq-head">
    <p class="mono-label" ${B("type", "Label")}>${T("(07) — FAQ")}</p>
    <h2 class="sec-title" aria-label="Questions, answered."><span class="st-a" ${B("type", "H2")}>${T("Questions,")}</span> <span class="st-b" ${B("stroke", "H2 · outline")}>answered.</span></h2>
    <p class="fq-sub" ${B("fade", "Text")}>Can't find yours? Send me a message and I'll reply personally.</p>
  </div>
  <ol class="fq-list">
    ${FAQ.map(([q, a], i) => `<li class="fq-row">
      <span class="rc-line" ${B("line", "Rule")} aria-hidden="true"></span>
      <button type="button" class="fq-q" aria-expanded="false" aria-controls="fq-${i}" ${B("fade", "Question")}>
        <span class="fq-n">${pad2(i + 1)}</span><span class="fq-t">${esc(q)}</span><i aria-hidden="true"></i>
      </button>
      <div class="fq-a" id="fq-${i}" role="region" hidden><p>${esc(a)}</p></div>
    </li>`).join("\n    ")}
  </ol>
</section>`;

// ---------------------------------------------------------------- contact
const contact = `
<section class="contact" id="contact" data-build="Contact" data-count="10" aria-label="Contact">
  <p class="mono-label" ${B("type", "Label")}>${T("(08) — Contact")}</p>
  <h2 class="ct-big" aria-label="${esc(CONTACT.big.join(" "))}">
    ${CONTACT.big.map((l) => `<span class="ct-line" ${B("stroke", "H2 · outline")}><span class="out">${esc(l)}</span><span class="fill" aria-hidden="true">${esc(l)}</span></span>`).join("\n    ")}
  </h2>
  <div class="ct-row">
    <a class="ct-mail" href="mailto:${CONTACT.email}" ${B("type", "Email")}>${T(CONTACT.email)}</a>
    <button type="button" class="ct-copy" data-email="${CONTACT.email}" ${B("fade", "Button")}>Copy email</button>
    <a class="ct-copy ct-wa" href="${CONTACT.whatsapp}" target="_blank" rel="noopener" ${B("fade", "Button")}>WhatsApp ↗</a>
    <p class="ct-time" ${B("fade", "Clock")} data-zone="${CONTACT.zone}"><i></i>${esc(CONTACT.city)} · <span>--:--:--</span></p>
  </div>

  <form class="audit" id="audit" data-endpoint="${CONTACT.formEndpoint}" novalidate ${B("fade", "Form · Free audit")}>
    <div class="au-head">
      <p class="g-h">Free Shopify store audit</p>
      <p class="au-sub">I'll review your speed, mobile UX and checkout, then send you a clear fix list. Free, no obligation. Reply by email within 24 hours.</p>
    </div>
    <label><span>Your name</span><input name="name" type="text" placeholder="Full name" autocomplete="name" required></label>
    <label><span>Your email</span><input name="email" type="email" placeholder="you@email.com" autocomplete="email" required></label>
    <label><span>Store link (optional)</span><input name="store" type="text" placeholder="yourstore.myshopify.com"></label>
    <label class="au-wide"><span>What do you need?</span><textarea name="message" rows="3" placeholder="e.g. Free store audit, theme fix, speed, custom section…" required></textarea></label>
    <div class="au-actions">
      <button type="submit" class="btn">Request my free audit <span aria-hidden="true">→</span></button>
      <a class="link" href="${CONTACT.whatsappAudit}" target="_blank" rel="noopener">Prefer WhatsApp?</a>
      <p class="au-msg" role="status" aria-live="polite"></p>
    </div>
  </form>

  <footer class="ct-foot">
    <span ${B("type", "Meta")}>${T(`${SITE.logo} ${SITE.name.join(" ").replace(".", "")}`)}</span>
    <nav ${B("fade", `Socials · ${CONTACT.socials.length}`)}>${CONTACT.socials.map(([l, h]) => `<a href="${h}" target="_blank" rel="noopener">${esc(l)} ↗</a>`).join("")}</nav>
    <span ${B("type", "Meta")}>${T(SITE.version)}</span>
  </footer>
  <p class="ct-legal">Shopify is a trademark of Shopify Inc.; this site is not affiliated with or endorsed by Shopify.</p>
</section>`;

// ---------------------------------------------------------------- page
const jsonLd = {
  "@context": "https://schema.org",
  "@type": "Person",
  name: "Sudhakar Arunachalam",
  jobTitle: "Shopify Developer",
  address: { "@type": "PostalAddress", addressLocality: "Coimbatore", addressCountry: "IN" },
  email: `mailto:${CONTACT.email}`,
  sameAs: CONTACT.socials.filter(([l]) => l !== "WhatsApp").map(([, h]) => h),
};

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(SITE.title)}</title>
<meta name="description" content="${esc(SITE.description)}">
<meta name="theme-color" content="#050505">
<script>document.documentElement.classList.add("js")</script>
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(SITE.title)}">
<meta property="og:description" content="Shopify stores, themes and apps built to sell. 8+ years in eCommerce.">
<meta property="og:image" content="${SITE.portrait}">
<meta name="twitter:card" content="summary">
<link rel="icon" href="img/favicon.svg" type="image/svg+xml">
<link rel="preload" href="fonts/archivo.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="fonts/geist.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="fonts/geist-mono.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="css/style.css">
<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
</head>
<body>
<a class="skip" href="#work">Skip to content</a>
<nav class="pill-nav" aria-label="Sections" aria-hidden="true">
  <a class="pn-logo" href="#" tabindex="-1">${esc(SITE.logo)}</a>
  ${SITE.nav.map(([l, h]) => `<a href="${h}" tabindex="-1">${esc(l)}</a>`).join("")}
  <a class="pn-talk" href="#contact" tabindex="-1">${esc(SITE.talk)} ↗</a>
</nav>
<main>
${hero}
${stack}
${work}
${services}
${process}
${about}
${why}
${faq}
${contact}
</main>
<div class="you" aria-hidden="true"><span>You</span></div>
<div class="status sec-status" aria-live="polite"><i></i><span class="st-text"></span><span class="st-bar"><b></b></span></div>
<script src="vendor/gsap.min.js"></script>
<script src="vendor/ScrollTrigger.min.js"></script>
<script src="vendor/Flip.min.js"></script>
<script src="vendor/lenis.min.js"></script>
<script src="js/build.js"></script>
<script src="js/main.js"></script>
</body>
</html>
`;

writeFileSync(new URL("./public/index.html", import.meta.url), html);
console.log(`public/index.html written (${(html.length / 1024).toFixed(1)} KB, ${WORK.length} projects)`);
