#!/usr/bin/env python3
"""Make the page's still images from a real product photo.

    python3 production/tools/photo_stills.py

Reads production/photos/mango.webp, a raw green mango shot on a cream seamless
backdrop, and writes:

  media/still/intro.webp         the photo, backdrop graded to exactly #FFF3DF
  media/still/intro-matte.webp   the mango cut out (alpha), laid over the title
                                 so "Mango Pickle" sits behind the fruit
  media/still/mango-hang.webp    the cut-out turned so it hangs from its stem,
                                 for the red product scene

and adds "still" entries for the intro and mango scenes to media/manifest.json.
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

SRC = bm.ROOT / "production" / "photos" / "mango.webp"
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


def main() -> int:
    if not SRC.exists():
        print(f"missing {rel(SRC)}")
        return 1
    OUT.mkdir(parents=True, exist_ok=True)
    f = np.asarray(Image.open(SRC).convert("RGB")).astype(np.float32)
    h, w = f.shape[:2]

    bg0 = bm.modal_color(bm.border_pixels(f))
    coef = bm.fit_backdrop(f, bg0)
    field = bm.eval_backdrop(coef, h, w) if coef is not None else bm._as_field(bg0) * np.ones((h, w, 1), np.float32)

    # 1. Intro still: backdrop graded to exactly the page cream, shadow kept.
    graded = bm.grade(f, field, CREAM)
    bm.save_webp(graded, OUT / "intro.webp", q=90)

    # 2. Matte for the title: the mango alone.
    rgb, a = cutout(f, field)
    save_rgba(rgb, a, OUT / "intro-matte.webp")

    ys, xs = np.nonzero(a > 0.5)
    bbox = [xs.min() / w, ys.min() / h, (xs.max() + 1) / w, (ys.max() + 1) / h]
    # The fruit body: columns that are solid in the lower half (stem and leaf excluded).
    y0, y1 = ys.min(), ys.max()
    low = a[int(y0 + 0.6 * (y1 - y0)):int(y0 + 0.8 * (y1 - y0))] > 0.5
    cols = np.nonzero(low.any(0))[0]
    body = [cols.min() / w, cols.max() / w]
    # Top of the fruit (not the stem): median top edge across the body's middle columns.
    c0, c1 = cols.min(), cols.max()
    mid = range(int(c0 + 0.25 * (c1 - c0)), int(c0 + 0.6 * (c1 - c0)))
    tops = [np.argmax(a[:, c] > 0.5) for c in mid]
    fruit_top = float(np.median(tops))
    fruit_bot = y1
    # The title's centre line sits on the top of the fruit, so the fruit hides
    # the lower half of the middle letters and the word still reads.
    title_y = fruit_top

    intro = {
        "ready": True,
        "kind": "still",
        "variants": {
            "landscape": {
                "w": w, "h": h,
                "poster": rel(OUT / "intro.webp"),
                "matte": rel(OUT / "intro-matte.webp"),
                "bbox": [round(v, 4) for v in bbox],
                "body": [round(v, 4) for v in body],
                "fruitTop": round(title_y / h, 4),
                "fruitBottom": round(fruit_bot / h, 4),
            }
        },
    }

    # 3. Hanging mango: turn the cut-out about the stem tip until the fruit's
    #    centre of mass sits straight below it, as it would on a string.
    stem = a[:, int(c0 + 0.5 * (c1 - c0)):] > 0.5            # stem is right of centre
    sy = int(np.argmax(stem.any(1)))
    sx = int(np.nonzero(stem[sy])[0].mean()) + int(c0 + 0.5 * (c1 - c0))
    wy, wx = np.nonzero(a > 0.5)
    cx, cy = wx.mean(), wy.mean()
    angle = math.degrees(math.atan2(-(cx - sx), cy - sy))    # PIL turns counter-clockwise
    R = int(math.hypot(w, h)) + 8
    big = Image.new("RGBA", (2 * R, 2 * R), (0, 0, 0, 0))
    src = Image.fromarray(np.dstack([rgb, a * 255]).round().clip(0, 255).astype(np.uint8), "RGBA")
    big.paste(src, (R - sx, R - sy))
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
    mango = {
        "ready": True,
        "kind": "still",
        "w": int(hw), "h": int(hh),
        "src": rel(hang_path),
        # Stem tip, the point it hangs and sways from (normalised).
        "pivot": [round((R - x0) / hw, 4), round((R - y0_) / hh, 4)],
        "bbox": [0, 0, 1, 1],
    }

    manifest = json.loads(bm.MANIFEST.read_text()) if bm.MANIFEST.exists() else {"scenes": {}}
    for name, entry in (("intro", intro), ("mango", mango)):
        cur = manifest["scenes"].get(name, {})
        if cur.get("ready") and cur.get("kind") != "still":
            print(f"{name}: footage already built, still not used")
            continue
        manifest["scenes"][name] = entry
    bm.MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"backdrop {bg0.round(1)} -> {CREAM}; turned {angle:.1f} deg to hang")
    print(f"stills -> {rel(OUT)}; manifest -> {rel(bm.MANIFEST)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
