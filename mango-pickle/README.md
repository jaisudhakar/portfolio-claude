# Mango Pickle — scroll story

A single-page, scroll-driven site for a small-batch raw mango pickle brand from
Guntur. Three scenes run from whole green mangoes to a sealed jar, and the page
ends in an order block. Static files only, no build step: upload this folder to
any host.

```
index.html            page
css/style.css         design system and layout
js/main.js            scroll engine, intro reel, frame scrubbers, nav, order form
vendor/lenis.min.js   smooth scrolling (Lenis 1.3)
fonts/                Fraunces (with SOFT axis) and Manrope, self-hosted
media/manifest.json   what footage exists; the page reads only this
production/           shot plan, Higgsfield prompts, media build tool
```

Preview locally:

```bash
cd mango-pickle && python3 -m http.server 8765
```

Any scene without footage or a photo shows a dashed **Footage pending** plate
where the product will sit.

**Real photos stand in for the footage.** Every scene currently uses the real
photos in `production/photos/`:

| Scene | Photo | What the page does with it |
| --- | --- | --- |
| Intro | `crate.webp`, `mango.webp` | A slow pull-back from a close-up of the crate's slotted front to the whole crate. Then 25 cut-outs of the mango (leaf removed) drop in under real gravity, bounce once and settle into a heap, and "Mango *Pickle*" rises from behind the fruit |
| How it's made: Picked green | `mango.webp` | Four raw mangoes hanging in the air |
| How it's made: Cut fresh | `cutting.webp` | The mango splitting into cubes mid-air |
| How it's made: Spiced and oiled | `jar-full.webp` | A close crop of the finished pickle, dissolved into red |
| Product: jar | `jar-empty.webp`, `jar-full.webp` | The empty jar fills from the base up as you scroll, then the gold lid drops on |
| Product: hanging mango | `mango.webp` | Hangs from its stem tip and sways gently |

The steps crossfade at each step mark. Every effect is a pure function of
scroll position, so scrolling back reverses it.

Rebuild them with `python3 production/tools/photo_stills.py`. It does four
things:

- grades each backdrop to exactly the page cream or red;
- cuts out the crate (and its front wall, laid over the heap of mangoes), the
  mango (with and without its leaf) and the gold lid;
- lays out the heap of mangoes in the crate (positions, turns, drop order);
- scales the empty jar to line up with the filled one;
- writes `media/still/` and marks those scenes `"kind": "still"` or
  `"stills"` in the manifest.

Building a scene's footage with `build_media.py` replaces its photos.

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
  jar sequence (C1 fill + C2 lid) is in the middle, and the hanging mango (D1)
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
  mango loop start loading when the intro finishes, coarse frames first.

Placeholders to replace in `js/main.js` → `CONFIG`: contact email, order email,
phone. Prices (₹149 / ₹299 / ₹549) are in `index.html`.

## Making the footage (Higgsfield)

All prompts and settings live in `production/plan.json`.

1. **Stills.** Generate them in plan order. Each still is an **edit of the one in
   `edit_of`** (pass the earlier job as an image reference), so camera, light and
   set carry through. `S_I2` is the master; all other stills descend from it.
   Model: GPT Image 2.6, high quality, 2k.
2. **Clips.** Generate each clip from its `start` to its `end` still (Seedance
   2.5, omni-reference with `start_image` / `end_image`, no audio). Run a
   480p draft first. Finalise a draft only once it passes QC.
3. **Download** stills to `production/raw/<id>.png` and clips to
   `production/raw/<id>.mp4`.
4. **QC:** run `python3 production/tools/build_media.py --qc`. This writes a
   contact sheet per clip to `production/qc/` and reports how far each clip's
   first and last frames are from its key stills. Check every sheet against the
   list below and regenerate anything that fails.
5. **Build:** run `python3 production/tools/build_media.py`. This joins clips with
   0.35 s dissolves, grades the backdrops, measures product boxes, exports
   frames, video, posters and the title matte, and marks scenes ready in the
   manifest.

### QC checklist (every clip)

- [ ] No morphing: mango count, shape and colour stay constant, and cubes stay cubes.
- [ ] No drifting framing on locked-off shots (A2, B1, B3, C1, C2, D1).
- [ ] No stray props, hands, people, utensils, text or logos.
- [ ] Real gravity and real-time speed: no floaty slow motion or speed ramps.
- [ ] Backdrop stays one flat colour, without a visible horizon or vignette.
- [ ] The last frame settles still (A2, B2, C2) and D1 returns to its start pose.

### Budget (Higgsfield prices as quoted for this plan)

| Item | Count | Credits |
| --- | --- | --- |
| Keyframe stills (2 credits each) | 14 | 28 |
| 480p drafts of all clips (3 credits/s) | 50 s | 150 |
| Final clips at 1080p (16 credits/s) | 50 s | 800 |
| **Total for one clean pass** | | **≈ 980** |

Allow roughly 25–40% more for regenerating clips that fail QC. Finishing at
720p instead (7 credits/s, ≈ 350) halves the cost, but caps the sharpest frame
set at 1280 px wide.

### Tool requirements

`ffmpeg`/`ffprobe` with libx264 and libvpx-vp9, Python 3.10+, `numpy`, `Pillow`.
