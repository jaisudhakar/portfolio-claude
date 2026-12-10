# Mango Pickle — scroll story

A single-page, scroll-driven site for a small-batch raw mango pickle brand from
Guntur. Three scenes run from whole green mangoes to a sealed jar, and the page
ends in an order block. Static files only, no build step: upload the folder to
any host.

```
index.html            page
css/style.css         design system and layout
js/main.js            scroll engine, intro reel, frame scrubbers, nav, order form
vendor/lenis.min.js   smooth scrolling (Lenis 1.3)
fonts/                Fraunces (with SOFT axis) and Manrope, self-hosted
media/manifest.json   what footage exists; the page reads only this
production/           clip plan (Kling), source photos, media build tools
```

Run it:

- **Quickest:** double-click `index.html`. Footage and fonts load straight from
  disk (`media/manifest.js` and `fonts/embedded.js` cover what browsers block
  for files opened this way).
- **Like the live site:** serve the folder and open http://localhost:8765

```bash
python3 -m http.server 8765
```

**Hosting (cPanel or any web host):** it's a static site with no database, so
upload these to `public_html` (or a subfolder such as `public_html/mango`):
`index.html`, `.htaccess`, `css/`, `js/`, `fonts/`, `vendor/` and `media/`
(about 31 MB). `production/` and `README.md` aren't needed on the server.
`.htaccess` teaches older Apache servers the `.webp`, `.webm` and `.woff2` file
types and sets compression and caching. If cPanel's File Manager hides it,
turn on "Show Hidden Files".

**The footage is real AI video made with Kling** (`kling-video-v2_5`, 1080p),
each clip starting and ending on the real photos in `production/photos/`. The
prompts and frames for every clip are in `production/kling.json`.

| Scene | Clips | What you see |
| --- | --- | --- |
| Intro | A1, A2 | The camera pulls back from the crate's slotted front to the whole crate, raw mangoes drop in and settle, then "Mango *Pickle*" rises from behind them |
| How it's made | B1, B2, B3 | Four mangoes are sliced mid-air, the cubes fall into a pile, then salt, chilli, mustard seeds and a drizzle of oil land on it |
| Product: jar | C1 | Pickle pours into the glass jar and fills it, then the gold lid comes down |
| Product: hanging mango | photo | The mango photo hangs from its stem and sways gently (no clip was made) |

Fixes made while checking the clips:

- **B1** turned one cut mango back into a whole fruit after 2.6 s (morphing), so
  only the first 2.6 s are used.
- **C1** showed a hand placing the lid between 4.33 s and 5.58 s. That span is
  cut out and the two sides joined with a 0.35 s dissolve.
- **B2/B3** were shot on a studio sweep (darker wall, brighter floor).
  `build_media.py` flattens them (`"flatten": true` in `plan.json`): it measures
  the backdrop in every frame and re-lights it to exactly the page red, so no
  frame edge shows.

Any scene without footage or a photo shows a dashed **Footage pending** plate
where the product will sit. `production/tools/photo_stills.py` builds photo-only
stand-ins from `production/photos/` (`"kind": "still"` in the manifest), which
`build_media.py` replaces with footage.

## How the page works

- **Intro (cream).** It plays once on load and scroll stays locked until it ends.
  The video is joined clip A1 (pull-back from the crate's slotted side) and A2
  (mangoes drop in), with a dissolve between them. The page zooms from full-screen
  cover to a fit that keeps the crate clear of the captions. When the fruit
  settles, "Mango *Pickle*" rises from behind the crate. A matte cut from the
  last frame hides the title's lower half behind the fruit.
- **How it's made (red, pinned).** Clips B1+B2+B3 become one WebP frame
  sequence drawn on a canvas. The frame shown is a pure function of scroll
  position. The footage fills the stage. On the left, a small step indicator
  (mango, knife and chilli icons joined by a line that fills as you scroll)
  shows one caption at a time, with a one-line description.
- **Product and order (red, pinned).** The order block is on the left: a
  two-line headline, size cards, a quantity stepper and Order now. The scrubbed
  jar sequence (C1: fill, then lid) is in the middle, and the hanging mango
  is on the right. The order button opens a summary sheet with a pre-filled
  order email.
- **Footer (cream).** Logo, one line and Order now on the left; Shop, Process
  and Contact link columns on the right. Each Process link lands on its step.
- **Fit, not crop.** Every backdrop is graded to exactly the page colour, so a
  frame can be scaled and placed anywhere without its edges showing. For each
  scene the manifest stores the product's bounding box. The page fits that box
  inside a "safe" area kept clear of all text, at every screen size.
- **Phones (portrait).** The product sits large at the top and captions go below.
  In the shop, the jar stays pinned at the top while the order block scrolls up
  beneath it. The jar gets whatever height the order block leaves free, so the
  two never overlap.
- **Reduced motion.** No scroll lock, no pinning, no smooth scroll. The finished
  states are shown instead: settled crate with title, last process frame,
  sealed jar.
- **Loading.** Only the intro loads first. The process frames, jar frames and
  hanging mango start loading when the intro finishes, coarse frames first.

Placeholders to replace in `js/main.js` → `CONFIG`: contact email, order email,
phone. Prices (₹149 / ₹299 / ₹549) are in `index.html`.

## Rebuilding the footage

1. Download each clip to `production/raw/<id>.mp4` (git-ignored). Kling result
   links expire after 24 hours.
2. **QC:** `python3 production/tools/build_media.py --qc` writes a contact sheet
   per clip to `production/qc/`. Check every sheet against the list below.
3. **Build:** `python3 production/tools/build_media.py intro process jar` joins
   clips with 0.35 s dissolves, grades (and where set, flattens) the backdrops,
   measures product boxes, exports frames, video, poster and title matte, and
   marks the scenes ready in `media/manifest.json`.

`production/plan.json` also keeps the original Higgsfield keyframe plan
(stills, prompts and budget) in case you want to make the footage there instead.

### QC checklist (every clip)

- [ ] No morphing: mango count, shape and colour stay constant, and cubes stay cubes.
- [ ] No drifting framing on locked-off shots (A2, B1, B2, B3, C1).
- [ ] No stray props, hands, people, utensils, text or logos.
- [ ] Real gravity and real-time speed: no floaty slow motion or speed ramps.
- [ ] Backdrop stays one flat colour, without a visible horizon or vignette.
- [ ] The last frame settles still (A2, B2, C1).

### Tool requirements

`ffmpeg`/`ffprobe` with libx264 and libvpx-vp9, Python 3.10+, `numpy`, `Pillow`.
