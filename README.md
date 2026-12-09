# Sudhakar Arunachalam — portfolio

Static, dependency-free site: a Figma-style "editor" portfolio where a crew of
agent cursors builds every section in front of the visitor.

## Edit content

All copy, projects, services, FAQ and contact details live in `src/content.mjs`.
After editing, regenerate the page:

```bash
node build.mjs
```

## Preview locally

```bash
cd public && python3 -m http.server 8765
```

## Deploy

Upload the contents of `public/` to any static host (your own server,
Netlify, Vercel, GitHub Pages). No build step is needed on the server.

## Structure

- `public/index.html` — generated page (do not edit by hand)
- `public/css/style.css` — design system and layout
- `public/js/build.js` — agent build engine (guides, skeletons, typing, scanline, counters)
- `public/js/main.js` — smooth scroll, section builds, filters, pinned process, carousel, FAQ, audit form, "You" selection box
- `public/vendor/` — GSAP 3.15 (+ ScrollTrigger, Flip) and Lenis 1.3, bundled locally
- `public/fonts/` — Archivo, Geist, Geist Mono (variable, self-hosted)
- `public/img/` — portrait and project previews

Build behaviours are set per element with `data-b` (`type`, `scan`, `stroke`,
`count`, `line`, `fade`) and labelled with `data-label`. Visitors with
"reduce motion" turned on see the finished page with no build animations.

## Other projects in this repo

- `mango-pickle/` — scroll-driven product story and order page for a raw mango
  pickle brand (see `mango-pickle/README.md`; footage is made with Higgsfield).
