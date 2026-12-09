#!/usr/bin/env python3
"""Make the page's still images from real product photos.

    python3 production/tools/photo_stills.py

Reads the photos in production/photos/ and writes, to media/still/:

  intro.webp, intro-matte.webp   crate.webp graded to exactly #FFF3DF, and the
                                 crate cut out (alpha) so "Mango Pickle" rises
                                 from behind its rim
  mango-hang.webp                mango.webp cut out and turned so it hangs from
                                 its stem, for the red product scene
  step-picked/cut/spiced.webp    the three "How it's made" steps on exactly
                                 #A8161A: the mango, cutting.webp, and a close
                                 crop of the pickle in jar-full.webp
  jar-empty/full/lid.webp        jar-empty.webp aligned to jar-full.webp, both
                                 graded to #A8161A, plus the gold lid cut out,
                                 so the page fills the jar and seals it

and writes "still"/"stills" entries for those scenes to media/manifest.json.
These stand in until the Higgsfield footage is built; build_media.py replaces
an entry when it builds that scene.

Needs numpy and Pillow.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_media as bm  # noqa: E402

OUT = bm.MEDIA / "still"
CREAM = bm.hex_rgb("#FFF3DF")


def rel(p: Path) -> str:
    return p.relative_to(bm.ROOT).as_posix()


def solid_mask(alpha: np.ndarray) -> np.ndarray:
    """Binary product mask: holes filled, specks in the backdrop removed."""
    m = Image.fromarray(((alpha > 0.5) * 255).astype(np.uint8))
    m = m.filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(5))   # drop specks
    # Flood the backdrop from every border pixel; whatever it cannot reach is product.
    h, w = alpha.shape
    pad = Image.new("L", (w + 2, h + 2), 0)
    pad.paste(m, (1, 1))
    ImageDraw.floodfill(pad, (0, 0), 128)
    a = np.asarray(pad)[1:-1, 1:-1]
    return a != 128


def _morph(mask: np.ndarray, flt) -> np.ndarray:
    return np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).filter(flt)) > 127


def _blur(x: np.ndarray, radius: float) -> np.ndarray:
    """Separable Gaussian blur of a 2-D float array (edges clamped)."""
    r = max(1, int(radius * 3))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / radius) ** 2)
    k /= k.sum()
    for axis in (0, 1):
        pad = [(0, 0), (0, 0)]
        pad[axis] = (r, r)
        xp = np.pad(x, pad, mode="edge")
        n = x.shape[axis]
        x = sum(w * np.take(xp, range(i, i + n), axis=axis) for i, w in enumerate(k))
    return x


def _local_mean(f: np.ndarray, mask: np.ndarray, radius: float) -> np.ndarray:
    """Mean colour of the masked pixels around each pixel."""
    m = mask.astype(np.float32)
    wgt = np.maximum(_blur(m, radius), 1e-3)
    return np.stack([_blur(f[..., c] * m, radius) / wgt for c in range(3)], -1)


def cutout(f: np.ndarray, field: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Return (rgb, alpha): the fruit, stem and leaf, without backdrop or shadow.

    The product is keyed against the backdrop as for the footage. The contact
    shadow under the fruit shares the backdrop's hue (R > G > B, blue fairly
    high) while the fruit is green and the stem deep brown, so shadow-coloured
    pixels in the lower half are dropped. Edge pixels are then un-mixed
    against the local backdrop colour."""
    soft, _ = bm.product_weight(f, field)
    r, g, b = (f[..., i] + 1.0 for i in range(3))
    h = f.shape[0]
    lower = (np.arange(h) > h * 0.55)[:, None]
    # Fruit skin keeps G >= R even at its darkest edge; the shadow is warmer.
    shadow = lower & (g / r < 0.935) & (g / r > 0.8) & (b / r > 0.5)
    keyed = (soft > 0.5) & ~shadow
    solid = solid_mask(keyed.astype(np.float32))
    # A filled hole that is plainly backdrop (the gap between leaf and fruit) stays open.
    open_gap = solid & ~keyed & (soft < 0.15)
    solid = (_blur(solid.astype(np.float32), 1.5) > 0.5) & ~open_gap   # smooth the outline
    core = _morph(solid, ImageFilter.MinFilter(5))
    back = _morph(~solid, ImageFilter.MinFilter(5))
    F = _local_mean(f, core, 3.0)          # nearby product colour
    B = _local_mean(f, back, 3.0)          # nearby backdrop (or shadow) colour
    d = F - B
    a = np.clip(((f - B) * d).sum(-1) / np.maximum((d * d).sum(-1), 1.0), 0, 1)
    a = np.where(core, 1.0, np.where(back, 0.0, a)).astype(np.float32)
    # Pixels that are plainly backdrop colour are never product, wherever they sit.
    a[np.linalg.norm(f - field, axis=-1) < 18] = 0.0
    # Un-mix the backdrop from edge pixels: C = aF + (1-a)B  ->  F = (C - (1-a)B) / a.
    safe = np.maximum(a, 0.08)[..., None]
    rgb = np.clip((f - (1.0 - safe) * B) / safe, 0, 255)
    rgb = np.where(core[..., None], f, rgb)
    return rgb, a


def save_rgba(rgb: np.ndarray, a: np.ndarray, path: Path) -> None:
    arr = np.dstack([rgb, a * 255]).round().clip(0, 255).astype(np.uint8)
    Image.fromarray(arr, "RGBA").save(path, "WEBP", quality=90, method=6, exact=True)


PHOTOS = bm.ROOT / "production" / "photos"
RED = bm.hex_rgb("#A8161A")


def load(name: str) -> np.ndarray:
    return np.asarray(Image.open(PHOTOS / name).convert("RGB")).astype(np.float32)


def backdrop(f: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """(modal backdrop colour, smooth per-pixel backdrop field)."""
    h, w = f.shape[:2]
    bg0 = bm.modal_color(bm.border_pixels(f))
    coef = bm.fit_backdrop(f, bg0)
    field = bm.eval_backdrop(coef, h, w) if coef is not None else bm._as_field(bg0) * np.ones((h, w, 1), np.float32)
    return bg0, field


def to_rgba(rgb: np.ndarray, a: np.ndarray) -> Image.Image:
    return Image.fromarray(np.dstack([rgb, a * 255]).round().clip(0, 255).astype(np.uint8), "RGBA")


def r4(v) -> list[float]:
    return [round(float(x), 4) for x in v]


def box_of(mask: np.ndarray) -> tuple[int, int, int, int]:
    ys, xs = np.nonzero(mask)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def fruit_only(f: np.ndarray, rgb: np.ndarray, a: np.ndarray) -> np.ndarray:
    """Alpha of the mango with its stem but without the leaf: leaf pixels (dark
    green, right of the stem) are dropped, then only the blob holding the
    fruit's centre is kept."""
    h, w = a.shape
    yy, xx = np.mgrid[0:h, 0:w]
    r, g = f[..., 0], f[..., 1]
    leaf = (xx > 0.574 * w) & ((r < 105) | (yy < 0.262 * h)) & ~((r > g) & (xx < 0.586 * w))
    m = (a > 0.5) & ~leaf
    im = Image.new("L", (w, h), 0)
    im.paste(Image.fromarray((m * 255).astype(np.uint8)))
    ys, xs = np.nonzero(m)
    ImageDraw.floodfill(im, (int(np.median(xs)), int(np.median(ys))), 128)
    body = _blur((np.asarray(im) == 128).astype(np.float32), 2.0) > 0.5
    return np.minimum(a, np.clip(_blur(body.astype(np.float32), 1.0), 0, 1))


def sprite(rgb: np.ndarray, a: np.ndarray, path: Path, height: int) -> dict:
    """Crop a cut-out to its box, choke the edge a touch (no cream from the
    original backdrop shows on other colours) and save it at a given height."""
    a = np.clip((a - 0.35) / 0.65, 0, 1)
    x0, y0, x1, y1 = box_of(a > 0.02)
    pad = 4
    x0, y0 = max(0, x0 - pad), max(0, y0 - pad)
    x1, y1 = min(a.shape[1], x1 + pad), min(a.shape[0], y1 + pad)
    pm = np.dstack([rgb[y0:y1, x0:x1] * a[y0:y1, x0:x1, None], a[y0:y1, x0:x1] * 255])
    img = Image.fromarray(pm.round().clip(0, 255).astype(np.uint8), "RGBA")
    w = int(round(img.width * height / img.height))
    img = img.resize((w, height), Image.LANCZOS)
    arr = np.asarray(img).astype(np.float32)
    al = arr[..., 3:4]
    arr[..., :3] = np.where(al > 0, arr[..., :3] * 255.0 / np.maximum(al, 1), 0)   # un-premultiply
    Image.fromarray(arr.round().clip(0, 255).astype(np.uint8), "RGBA").save(path, "WEBP", quality=90, method=6, exact=True)
    return {"src": rel(path), "w": w, "h": height}


def rotated(img: Image.Image, deg: float) -> Image.Image:
    """Rotate an RGBA sprite (premultiplied, so edges stay clean)."""
    arr = np.asarray(img).astype(np.float32)
    pm = arr.copy()
    pm[..., :3] *= arr[..., 3:4] / 255.0
    out = Image.fromarray(pm.round().astype(np.uint8), "RGBA").rotate(deg, resample=Image.BICUBIC, expand=True)
    pr = np.asarray(out).astype(np.float32)
    al = pr[..., 3:4]
    pr[..., :3] = np.where(al > 0, pr[..., :3] * 255.0 / np.maximum(al, 1), 0)
    return Image.fromarray(pr.round().clip(0, 255).astype(np.uint8), "RGBA")


# ------------------------------------------------------------------ mango
def mango_scenes() -> tuple[dict, np.ndarray, np.ndarray]:
    """The hanging mango (red product scene). Returns (entry, rgb, alpha) of
    the upright cut-out, reused for the first process step."""
    f = load("mango.webp")
    h, w = f.shape[:2]
    _, field = backdrop(f)
    rgb, a = cutout(f, field)
    ys, xs = np.nonzero(a > 0.5)
    y0, y1 = ys.min(), ys.max()
    low = a[int(y0 + 0.6 * (y1 - y0)):int(y0 + 0.8 * (y1 - y0))] > 0.5
    cols = np.nonzero(low.any(0))[0]
    c0, c1 = cols.min(), cols.max()

    # Turn the cut-out about the stem tip until the fruit's centre of mass
    # sits straight below it, as it would on a string.
    stem = a[:, int(c0 + 0.5 * (c1 - c0)):] > 0.5            # stem is right of centre
    sy = int(np.argmax(stem.any(1)))
    sx = int(np.nonzero(stem[sy])[0].mean()) + int(c0 + 0.5 * (c1 - c0))
    wy, wx = np.nonzero(a > 0.5)
    cx, cy = wx.mean(), wy.mean()
    angle = math.degrees(math.atan2(-(cx - sx), cy - sy))    # PIL turns counter-clockwise
    R = int(math.hypot(w, h)) + 8
    big = Image.new("RGBA", (2 * R, 2 * R), (0, 0, 0, 0))
    big.paste(to_rgba(rgb, a), (R - sx, R - sy))
    # Rotate premultiplied so edges do not pick up dark fringes.
    arr = np.asarray(big).astype(np.float32)
    pm = arr.copy()
    pm[..., :3] *= arr[..., 3:4] / 255.0
    pm_img = Image.fromarray(pm.round().astype(np.uint8), "RGBA").rotate(angle, resample=Image.BICUBIC, center=(R, R))
    pr = np.asarray(pm_img).astype(np.float32)
    al = pr[..., 3:4]
    pr[..., :3] = np.where(al > 0, pr[..., :3] * 255.0 / np.maximum(al, 1), 0)
    ys2, xs2 = np.nonzero(pr[..., 3] > 8)
    pad = 6
    x0, x1 = max(0, xs2.min() - pad), min(2 * R, xs2.max() + 1 + pad)
    y0_, y1_ = max(0, ys2.min() - pad), min(2 * R, ys2.max() + 1 + pad)
    crop = pr[y0_:y1_, x0:x1]
    hang_path = OUT / "mango-hang.webp"
    Image.fromarray(crop.round().clip(0, 255).astype(np.uint8), "RGBA").save(hang_path, "WEBP", quality=90, method=6, exact=True)
    hw, hh = x1 - x0, y1_ - y0_
    entry = {
        "ready": True,
        "kind": "still",
        "w": int(hw), "h": int(hh),
        "src": rel(hang_path),
        # Stem tip, the point it hangs and sways from (normalised).
        "pivot": [round((R - x0) / hw, 4), round((R - y0_) / hh, 4)],
        "bbox": [0, 0, 1, 1],
    }
    print(f"mango: turned {angle:.1f} deg to hang")
    fa = fruit_only(f, rgb, a)
    fruit = sprite(rgb, fa, OUT / "mango-fruit.webp", 360)
    return entry, rgb, fa, fruit


# ------------------------------------------------------------------ intro
def pile_layout(fruit: dict, rim: float) -> list[dict]:
    """Where each mango comes to rest in the crate (photo pixels), heaped in the
    middle. Back rows first: that is also the drawing and drop order."""
    rng = np.random.default_rng(7)
    s0 = 215 / fruit["h"]                       # a mango about 215 px long
    rows = [
        (rim + 100, np.linspace(395, 1150, 7), 0.0),     # back
        (rim + 55, np.linspace(500, 1055, 5), 30.0),     # top of the heap
        (rim + 170, np.linspace(385, 1170, 7), 0.0),     # middle
        (rim + 240, np.linspace(420, 1135, 6), 0.0),     # front, mostly behind the wall
    ]
    items = []
    for row, (y, xs, bump) in enumerate(rows):
        for x in xs:
            lying = rng.random() < 0.75
            rot = (rng.choice([-1, 1]) * rng.uniform(62, 112)) if lying else rng.uniform(-28, 28)
            yy = y + bump * ((x - 775) / 300) ** 2
            items.append({
                "x": round(float(x + rng.uniform(-14, 14)), 1),
                "y": round(float(yy + rng.uniform(-12, 12)), 1),
                "rot": round(float(rot), 1),
                "spin": round(float(rng.uniform(-55, 55)), 1),   # turn while falling
                "s": round(float(s0 * rng.uniform(0.93, 1.07)), 4),
                "delay": round(float(row * 0.26 + rng.uniform(0, 0.32)), 3),
            })
    return items


def pile_top(items: list[dict], fruit: dict) -> float:
    top = 1e9
    for it in items:
        t = math.radians(it["rot"])
        hh = (abs(math.sin(t)) * fruit["w"] + abs(math.cos(t)) * fruit["h"]) * it["s"] / 2
        top = min(top, it["y"] - hh)
    return top


def crate_intro(fruit: dict) -> dict:
    """The empty red crate on cream: graded photo plus a solid matte of the
    crate, laid over the title so "Mango Pickle" rises from behind its rim."""
    f = load("crate.webp")
    h, w = f.shape[:2]
    bg0, field = backdrop(f)
    graded = bm.grade(f, field, CREAM)
    bm.save_webp(graded, OUT / "intro.webp", q=90)

    r, g, b = f[..., 0], f[..., 1], f[..., 2]
    plastic = (r - g > 55) & (r - b > 45)
    # Slots and handles are filled: the title hides behind the whole crate.
    solid = solid_mask(plastic.astype(np.float32))
    solid = _blur(solid.astype(np.float32), 1.5) > 0.5
    a = np.clip(_blur(solid.astype(np.float32), 0.8), 0, 1)
    save_rgba(graded, a, OUT / "intro-matte.webp")
    # The front wall and side rims, laid over the mangoes so they sit inside.
    yy, xx = np.mgrid[0:h, 0:w]
    front_top = 0.473 * h
    fa = a * ((yy >= front_top) | (xx < 0.171 * w) | (xx > 0.83 * w))
    save_rgba(graded, fa, OUT / "intro-front.webp")

    x0, y0, x1, y1 = box_of(solid)
    mid = range(int(x0 + 0.2 * (x1 - x0)), int(x0 + 0.8 * (x1 - x0)))
    rim = float(np.median([np.argmax(solid[:, c]) for c in mid]))
    items = pile_layout(fruit, rim)
    top = pile_top(items, fruit)
    print(f"crate: backdrop {bg0.round(1)} -> {CREAM}; box {x0},{y0}-{x1},{y1}; rim y {rim:.0f}; "
          f"{len(items)} mangoes, heap top y {top:.0f}")
    return {
        "ready": True,
        "kind": "still",
        "variants": {
            "landscape": {
                "w": w, "h": h,
                "poster": rel(OUT / "intro.webp"),
                "matte": rel(OUT / "intro-matte.webp"),
                "bbox": r4([x0 / w, y0 / h, x1 / w, y1 / h]),
                "rimY": round(rim / h, 4),
                "fruitTop": round(rim / h, 4),
                # Where the opening close-up looks: the slotted front wall.
                "focus": r4([(x0 + x1) / 2 / w, (y0 + 0.72 * (y1 - y0)) / h]),
                # Raw mangoes that drop into the crate, in photo pixels.
                "pile": {
                    "fruit": fruit,
                    "front": rel(OUT / "intro-front.webp"),
                    "top": round(top / h, 4),
                    "items": items,
                },
            }
        },
    }


# ------------------------------------------------------------------ process
SIDE = 1024
ROOT_STILL = OUT


def red_square(img_rgb: np.ndarray, field: np.ndarray) -> np.ndarray:
    return bm.grade(img_rgb, field, RED)


def on_red(rgb: np.ndarray, a: np.ndarray, height_frac: float, cx: float = 0.5, cy: float = 0.5) -> np.ndarray:
    """Place a cut-out on a square of exactly the page red."""
    x0, y0, x1, y1 = box_of(a > 0.5)
    pad = 8
    x0, y0 = max(0, x0 - pad), max(0, y0 - pad)
    x1, y1 = min(a.shape[1], x1 + pad), min(a.shape[0], y1 + pad)
    s = height_frac * SIDE / (y1 - y0)
    tw, th = int(round((x1 - x0) * s)), int(round((y1 - y0) * s))
    # Premultiplied resize keeps the edges clean.
    pm = np.dstack([rgb[y0:y1, x0:x1] * a[y0:y1, x0:x1, None], a[y0:y1, x0:x1] * 255])
    pm = np.asarray(Image.fromarray(pm.round().clip(0, 255).astype(np.uint8), "RGBA").resize((tw, th), Image.LANCZOS)).astype(np.float32)
    out = np.ones((SIDE, SIDE, 3), np.float32) * RED
    ox, oy = int(SIDE * cx - tw / 2), int(SIDE * cy - th / 2)
    al = pm[..., 3:4] / 255.0
    out[oy:oy + th, ox:ox + tw] = pm[..., :3] + out[oy:oy + th, ox:ox + tw] * (1 - al)
    return out


def process_scene(mango_rgb: np.ndarray, mango_a: np.ndarray, jar_full_graded: np.ndarray) -> dict:
    paths = []
    # 1. Picked green: the whole raw mango, upright, floating on red.
    # Four raw mangoes hanging in the air, as they leap from the crate.
    fruit = Image.open(ROOT_STILL / "mango-fruit.webp").convert("RGBA")
    canvas = Image.new("RGBA", (SIDE, SIDE), tuple(int(v) for v in RED) + (255,))
    for cx, cy, deg, hgt in ((0.43, 0.29, 14, 300), (0.63, 0.45, -28, 290),
                             (0.37, 0.64, 58, 285), (0.63, 0.73, -12, 310)):
        sp = fruit.resize((int(fruit.width * hgt / fruit.height), hgt), Image.LANCZOS)
        sp = rotated(sp, deg)
        canvas.alpha_composite(sp, (int(cx * SIDE - sp.width / 2), int(cy * SIDE - sp.height / 2)))
    picked = np.asarray(canvas.convert("RGB")).astype(np.float32)
    paths.append(OUT / "step-picked.webp")
    bm.save_webp(picked, paths[-1], q=88)

    # 2. Cut fresh: the mango splitting into cubes mid-air.
    f = load("cutting.webp")
    if f.shape[:2] != (SIDE, SIDE):
        f = np.asarray(Image.fromarray(f.astype(np.uint8)).resize((SIDE, SIDE), Image.LANCZOS)).astype(np.float32)
    bg0, field = backdrop(f)
    cut = red_square(f, field)
    paths.append(OUT / "step-cut.webp")
    bm.save_webp(cut, paths[-1], q=88)
    print(f"cutting: backdrop {bg0.round(1)} -> {RED}")

    # 3. Spiced and oiled: a close look at the finished pickle (chilli, oil,
    #    mustard seed), cropped from inside the filled jar and dissolved into red.
    g = jar_full_graded
    cx, cy, half = 512, 830, 270
    crop = g[cy - half:cy + half, cx - half:cx + half]
    n = 860
    crop = np.asarray(Image.fromarray(np.clip(crop + 0.5, 0, 255).astype(np.uint8)).resize((n, n), Image.LANCZOS)).astype(np.float32)
    yy, xx = (np.mgrid[0:n, 0:n] / (n - 1) - 0.5) * 2
    rr = np.hypot(xx, yy)
    m = bm.smoothstep(1.0, 0.5, rr)[..., None]
    spiced = np.ones((SIDE, SIDE, 3), np.float32) * RED
    o = (SIDE - n) // 2
    spiced[o:o + n, o:o + n] = crop * m + spiced[o:o + n, o:o + n] * (1 - m)
    paths.append(OUT / "step-spiced.webp")
    bm.save_webp(spiced, paths[-1], q=88)

    return {
        "ready": True,
        "kind": "stills",
        "mode": "steps",
        "w": SIDE, "h": SIDE,
        "bbox": [0.2, 0.1, 0.8, 0.94],
        "steps": [0, 0.36, 0.68],
        "layers": [{"src": rel(p)} for p in paths],
    }


# ------------------------------------------------------------------ jar
def jar_scene() -> tuple[dict, np.ndarray]:
    """Empty jar -> filled jar -> gold lid, all in the filled jar's frame."""
    full = load("jar-full.webp")
    empty = load("jar-empty.webp")
    h, w = full.shape[:2]
    _, ff = backdrop(full)
    _, fe = backdrop(empty)
    gfull = bm.grade(full, ff, RED)
    gempty = bm.grade(empty, fe, RED)

    def jar_box(f, field):
        soft, _ = bm.product_weight(f, field)
        return bm.bbox_of(soft)

    bf = np.array(jar_box(full, ff)) * [w, h, w, h]
    be = np.array(jar_box(empty, fe)) * ([empty.shape[1], empty.shape[0]] * 2)
    # Scale the empty jar so rim-to-base matches lid-to-base, base and centre aligned.
    s = (bf[3] - bf[1]) / (be[3] - be[1])
    ecx, fcx = (be[0] + be[2]) / 2, (bf[0] + bf[2]) / 2
    # Output pixel (X, Y) samples empty at ((X - fcx)/s + ecx, (Y - bf3)/s + be3).
    coeffs = (1 / s, 0, ecx - fcx / s, 0, 1 / s, be[3] - bf[3] / s)
    im = Image.fromarray(np.clip(gempty + 0.5, 0, 255).astype(np.uint8))
    fillc = tuple(int(v) for v in RED)
    aligned = np.asarray(im.transform((w, h), Image.AFFINE, coeffs, resample=Image.BICUBIC, fillcolor=fillc)).astype(np.float32)
    print(f"jar: full box {bf.round()}, empty box {be.round()}, scale {s:.3f} "
          f"(widths {bf[2]-bf[0]:.0f} vs {(be[2]-be[0])*s:.0f})")

    # The gold lid: warm, bright, low blue, in the top of the frame.
    r, g, b = full[..., 0], full[..., 1], full[..., 2]
    gold = (g > 85) & (g - b > 25) & (r - g < 90)
    gold[int(h * 0.3):] = False
    rows = gold.sum(1)
    top = int(np.argmax(rows > w * 0.05))
    peak = rows.max()
    lid_bot = top + int(np.argmax(rows[top:] < peak * 0.25))
    # The lid is a simple drum: fill each row between its outermost gold pixels,
    # which takes in the darker band round its lower edge.
    lid = np.zeros_like(gold)
    for y in range(top, lid_bot + 2):
        xs = np.nonzero(gold[y])[0]
        if xs.size > w * 0.02:
            lid[y, xs.min():xs.max() + 1] = True
    lid = _blur(lid.astype(np.float32), 1.2) > 0.5
    la = np.clip(_blur(lid.astype(np.float32), 0.8), 0, 1)
    lx0, ly0, lx1, ly1 = box_of(lid)
    print(f"jar: lid rows {ly0}-{ly1} (bottom edge {lid_bot}), x {lx0}-{lx1}")

    # The filled jar below the lid; above it, the (aligned) empty jar's neck,
    # so the fill edge never shows the lid early.
    seam = lid_bot + 4
    fill_img = gfull.copy()
    k = 10
    wgt = np.clip((np.arange(h) - (seam - k)) / (2 * k), 0, 1)[:, None, None]
    fill_img = gfull * wgt + aligned * (1 - wgt)

    bm.save_webp(aligned, OUT / "jar-empty.webp", q=88)
    bm.save_webp(fill_img, OUT / "jar-full.webp", q=88)
    save_rgba(gfull, la, OUT / "jar-lid.webp")
    return {
        "ready": True,
        "kind": "stills",
        "mode": "fill",
        "w": w, "h": h,
        "bbox": r4([bf[0] / w, bf[1] / h, bf[2] / w, bf[3] / h]),
        # The pickle rises from the base of the jar to just under the lid.
        "fillFrom": round(float(bf[3] - 0.02 * h) / h, 4),
        "fillTo": round(seam / h, 4),
        "feather": 0.05,
        "lidDrop": 0.09,
        "layers": [{"src": rel(OUT / n)} for n in ("jar-empty.webp", "jar-full.webp", "jar-lid.webp")],
    }, gfull


def main() -> int:
    for n in ("mango.webp", "crate.webp", "cutting.webp", "jar-empty.webp", "jar-full.webp"):
        if not (PHOTOS / n).exists():
            print(f"missing {rel(PHOTOS / n)}")
            return 1
    OUT.mkdir(parents=True, exist_ok=True)
    mango, mrgb, ma, fruit = mango_scenes()
    intro = crate_intro(fruit)
    jar, gfull = jar_scene()
    process = process_scene(mrgb, ma, gfull)

    manifest = json.loads(bm.MANIFEST.read_text()) if bm.MANIFEST.exists() else {"scenes": {}}
    for name, entry in (("intro", intro), ("mango", mango), ("process", process), ("jar", jar)):
        cur = manifest["scenes"].get(name, {})
        if cur.get("ready") and cur.get("kind") not in ("still", "stills"):
            print(f"{name}: footage already built, photo not used")
            continue
        manifest["scenes"][name] = entry
    bm.MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"stills -> {rel(OUT)}; manifest -> {rel(bm.MANIFEST)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
