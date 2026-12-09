#!/usr/bin/env python3
"""Turn raw Higgsfield clips into web media for the Mango Pickle page.

    python3 production/tools/build_media.py            # build every scene whose clips exist
    python3 production/tools/build_media.py process    # build one scene
    python3 production/tools/build_media.py --qc       # contact sheets + end-frame checks only

Reads production/plan.json and production/raw/<clip id>.mp4 (and <still id>.png
for QC). Writes media/<scene>/... and updates media/manifest.json.

For every scene it:
  1. joins the scene's clips with short dissolves (ffmpeg xfade);
  2. grades the backdrop to exactly the page colour, frame by frame, keeping
     real contact shadows but flattening light falloff and flicker;
  3. measures the product's bounding box so the page can keep text clear of it;
  4. exports either a frame sequence (scroll-scrubbed scenes), a video plus
     poster and title matte (intro reel) or a seamless loop (hanging mango).

Needs ffmpeg/ffprobe on PATH, numpy and Pillow.
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]          # mango-pickle/
PLAN = ROOT / "production" / "plan.json"
RAW = ROOT / "production" / "raw"
WORK = ROOT / "production" / ".work"
QC = ROOT / "production" / "qc"
MEDIA = ROOT / "media"
MANIFEST = MEDIA / "manifest.json"

# Backdrop keying thresholds (8-bit RGB units).
CHROMA_LO, CHROMA_HI = 14.0, 34.0     # chroma distance: backdrop -> product
DARK_PRODUCT, BRIGHT_PRODUCT = 0.62, 1.22   # luminance ratio vs backdrop counted as product
FLATTEN_LO, FLATTEN_HI = 0.025, 0.09        # luminance deviation flattened to exact page colour


# ------------------------------------------------------------------ helpers
def run(cmd: list[str]) -> None:
    print("  $", " ".join(str(c) for c in cmd[:8]), "…" if len(cmd) > 8 else "")
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)


def probe(path: Path) -> dict:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-count_packets",
         "-show_entries", "stream=width,height,r_frame_rate,nb_read_packets:format=duration",
         "-of", "json", str(path)],
        check=True, capture_output=True, text=True).stdout
    j = json.loads(out)
    st, fmt = j["streams"][0], j["format"]
    num, den = st["r_frame_rate"].split("/")
    return {"w": int(st["width"]), "h": int(st["height"]), "fps": float(num) / float(den),
            "frames": int(st.get("nb_read_packets", 0)), "dur": float(fmt["duration"])}


def hex_rgb(h: str) -> np.ndarray:
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float32)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def luma(a: np.ndarray) -> np.ndarray:
    return a[..., 0] * 0.2126 + a[..., 1] * 0.7152 + a[..., 2] * 0.0722


def read_frames(path: Path, w: int, h: int):
    """Yield RGB float32 frames from a video."""
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-i", str(path), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                         stdout=subprocess.PIPE)
    size = w * h * 3
    try:
        while True:
            buf = p.stdout.read(size)
            if len(buf) < size:
                break
            yield np.frombuffer(buf, np.uint8).reshape(h, w, 3).astype(np.float32)
    finally:
        p.stdout.close()
        p.wait()


class VideoWriter:
    """Pipe RGB frames into ffmpeg; writes a near-lossless intermediate."""

    def __init__(self, path: Path, w: int, h: int, fps: float):
        self.p = subprocess.Popen(
            ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}",
             "-r", f"{fps}", "-i", "-", "-c:v", "libx264", "-preset", "medium", "-crf", "6",
             "-pix_fmt", "yuv444p", str(path)], stdin=subprocess.PIPE)

    def write(self, f: np.ndarray) -> None:
        self.p.stdin.write(np.clip(f + 0.5, 0, 255).astype(np.uint8).tobytes())

    def close(self) -> None:
        self.p.stdin.close()
        self.p.wait()


# ------------------------------------------------------------------ backdrop analysis
def border_pixels(f: np.ndarray, frac: float = 0.03) -> np.ndarray:
    h, w = f.shape[:2]
    bw, bh = max(2, int(w * frac)), max(2, int(h * frac))
    return np.concatenate([f[:bh].reshape(-1, 3), f[-bh:].reshape(-1, 3),
                           f[:, :bw].reshape(-1, 3), f[:, -bw:].reshape(-1, 3)])


def modal_color(px: np.ndarray) -> np.ndarray:
    """Mean of the most common coarse colour bin: robust backdrop estimate."""
    q = (px // 12).astype(np.int32)
    keys = q[:, 0] * 10000 + q[:, 1] * 100 + q[:, 2]
    vals, counts = np.unique(keys, return_counts=True)
    top = vals[np.argmax(counts)]
    sel = px[keys == top]
    near = px[np.linalg.norm(px - sel.mean(0), axis=1) < 22]
    return near.mean(0)


def _as_field(bg: np.ndarray) -> np.ndarray:
    return bg if bg.ndim == 3 else bg[None, None, :]


def product_weight(f: np.ndarray, bg: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Return (alpha, ratio): alpha 1 = product, 0 = backdrop; ratio = luminance vs backdrop.
    bg is one colour (3,) or a per-pixel backdrop field (h, w, 3)."""
    B = _as_field(bg)
    L = luma(f) + 1.0
    Lb = luma(B) + 1.0
    ratio = L / Lb
    # Compare colour with brightness normalised, so shadows read as backdrop.
    chroma = np.linalg.norm(f / L[..., None] - B / Lb[..., None], axis=-1) * Lb
    a = np.maximum.reduce([
        smoothstep(CHROMA_LO, CHROMA_HI, chroma),
        smoothstep(DARK_PRODUCT + 0.12, DARK_PRODUCT, ratio),
        smoothstep(BRIGHT_PRODUCT - 0.08, BRIGHT_PRODUCT, ratio),
    ])
    return a, ratio


def _basis(h: int, w: int) -> np.ndarray:
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    x, y = x / max(1, w - 1) - 0.5, y / max(1, h - 1) - 0.5
    return np.stack([np.ones_like(x), x, y, x * x, x * y, y * y], -1)


def fit_backdrop(f: np.ndarray, bg: np.ndarray) -> np.ndarray | None:
    """Fit a smooth quadratic backdrop field (light falloff, vignette) to the
    pixels that read as backdrop. Returns 6x3 coefficients, or None when too
    little backdrop is visible (e.g. the opening close-up)."""
    h, w = f.shape[:2]
    k = max(1, w // 160)
    hs, ws = h // k, w // k
    small = f[:hs * k, :ws * k].reshape(hs, k, ws, k, 3).mean((1, 3))
    a, _ = product_weight(small, bg)
    mask = a < 0.05
    if mask.mean() < 0.08:
        return None
    X = _basis(hs, ws)
    coef = None
    for _ in range(2):
        if mask.sum() < 50:
            return coef
        coef, *_ = np.linalg.lstsq(X[mask], small[mask], rcond=None)
        pred = X @ coef
        # Second pass ignores contact shadows so they are not flattened away.
        mask &= (luma(small) + 1) / (luma(pred) + 1) > 0.94
    return coef


def eval_backdrop(coef: np.ndarray, h: int, w: int) -> np.ndarray:
    return (_basis(h, w) @ coef).astype(np.float32)


def grade(f: np.ndarray, bg: np.ndarray, target: np.ndarray) -> np.ndarray:
    """Recolour backdrop pixels to the exact page colour; leave the product alone."""
    a, ratio = product_weight(f, bg)
    dev = np.abs(ratio - 1.0)
    keep = smoothstep(FLATTEN_LO, FLATTEN_HI, dev)          # real shadows survive, falloff flattens
    shade = 1.0 + (np.minimum(ratio, 1.6) - 1.0) * keep
    back = target[None, None, :] * shade[..., None]
    return f * a[..., None] + back * (1.0 - a[..., None])


def bbox_of(alpha: np.ndarray, thresh: float = 0.5) -> list[float] | None:
    m = alpha > thresh
    h, w = m.shape
    rows = np.where(m.sum(1) > max(3, w * 0.004))[0]
    cols = np.where(m.sum(0) > max(3, h * 0.004))[0]
    if len(rows) == 0 or len(cols) == 0:
        return None
    return [cols[0] / w, rows[0] / h, (cols[-1] + 1) / w, (rows[-1] + 1) / h]


def union(a, b):
    if a is None:
        return b
    if b is None:
        return a
    return [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]


def pad_box(b, p=0.015):
    return [round(max(0, b[0] - p), 4), round(max(0, b[1] - p), 4),
            round(min(1, b[2] + p), 4), round(min(1, b[3] + p), 4)]


# ------------------------------------------------------------------ backdrop plate
# Studio sweeps (a darker wall curving into a brighter floor) are too uneven for
# the quadratic field above. With the camera locked off, the backdrop can be
# measured per pixel across the whole clip instead, then divided out.
def _gauss1d(sigma: float) -> np.ndarray:
    r = max(1, int(sigma * 3))
    x = np.arange(-r, r + 1, dtype=np.float32)
    k = np.exp(-x * x / (2 * sigma * sigma))
    return k / k.sum()


def _blur(a: np.ndarray, sigma: float) -> np.ndarray:
    """Separable Gaussian blur over the first two axes (edge-padded)."""
    k = _gauss1d(sigma)
    r = len(k) // 2
    for ax in (0, 1):
        pad = [(0, 0)] * a.ndim
        pad[ax] = (r, r)
        b = np.pad(a, pad, mode="edge")
        out = np.zeros_like(a)
        for i, kv in enumerate(k):
            sl = [slice(None)] * a.ndim
            sl[ax] = slice(i, i + a.shape[ax])
            out += kv * b[tuple(sl)]
        a = out
    return a


def backdrop_like(f: np.ndarray, ref: np.ndarray) -> np.ndarray:
    """Soft 0..1 weight of pixels whose hue matches the backdrop colour ref, one
    colour (3,) or a per-pixel field (h, w, 3). Brightness is ignored, so light
    falloff and shadows count as backdrop."""
    h, sat, val = _hsv(f)
    rh, rs, rv = _hsv(np.broadcast_to(_as_field(ref), f.shape[:-1] + (3,)) if np.ndim(ref) > 1 else
                      np.asarray(ref, np.float32)[None, :])
    dh = np.abs((h - rh + 0.5) % 1.0 - 0.5) * 360.0          # hue distance in degrees
    return (smoothstep(16.0, 8.0, dh) * smoothstep(0.45 * rs, 0.7 * rs, sat)
            * smoothstep(0.12, 0.25, val / np.maximum(rv, 1e-3)))


def _hsv(a: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    a = np.asarray(a, np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx, mn = a.max(-1), a.min(-1)
    d = mx - mn + 1e-6
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) / 6.0
    return h % 1.0, d / (mx + 1e-6), mx / 255.0


def backdrop_plate(src: Path, small_w: int = 192) -> tuple[np.ndarray, list[float]]:
    """Per-pixel backdrop colour of a locked-off clip at low resolution, plus a
    per-frame exposure factor. Pixels never seen as backdrop (under the product)
    are filled smoothly from around them."""
    info = probe(src)
    w, h = info["w"], info["h"]
    sh = max(2, round(h * small_w / w))
    stack = [np.asarray(Image.fromarray(np.clip(f, 0, 255).astype(np.uint8)).resize((small_w, sh), Image.BILINEAR),
                        np.float32) for f in read_frames(src, w, h)]
    ref = modal_color(np.concatenate([border_pixels(sm) for sm in stack[::4]]))
    masks = []
    for sm in stack:
        m = backdrop_like(sm, ref) > 0.85
        # keep clear of the product edge so contact shadows are not measured as
        # backdrop; isolated specks (salt, seeds) are left to the median
        m &= _blur((~m).astype(np.float32), small_w / 120) < 0.12
        masks.append(m)
    st = np.stack(stack)
    ms = np.stack(masks)
    vals = np.where(ms[..., None], st, np.nan)
    with np.errstate(all="ignore"):
        plate = np.nanmedian(vals, axis=0)
    seen = ~np.isnan(plate[..., 0])
    plate = np.nan_to_num(plate)
    # normalised convolution fills the unseen area, then a light overall smoothing
    known = seen.copy()
    sig = small_w / 16
    while not known.all():
        num = _blur(plate * known[..., None], sig)
        den = _blur(known.astype(np.float32)[..., None], sig)
        ok = (den[..., 0] > 0.02) & ~known
        plate[ok] = (num / np.maximum(den, 1e-6))[ok]
        known |= ok
        sig *= 1.6
    plate = _blur(plate, small_w / 90)
    # per-frame exposure relative to the plate (Kling clips drift slightly)
    expo = []
    Lp = luma(plate) + 1.0
    for sm, m in zip(stack, masks):
        expo.append(float(np.median((luma(sm) + 1.0)[m] / Lp[m])) if m.sum() > 200 else 1.0)
    # smooth the exposure track so it cannot flicker
    e = np.array(expo, np.float32)
    k = _gauss1d(3.0); r = len(k) // 2
    e = np.convolve(np.pad(e, r, mode="edge"), k, mode="valid")
    print(f"    plate: {seen.mean():.0%} measured, exposure {e.min():.3f}-{e.max():.3f}")
    return plate, e.tolist()


def flatten_clip(src: Path, dst: Path, target_hex: str) -> None:
    """Divide a clip by its backdrop plate so the backdrop is exactly the page
    colour everywhere; the product keeps its colours (luminance gain only) and
    shadows keep their depth."""
    target = hex_rgb(target_hex)
    plate, expo = backdrop_plate(src)
    info = probe(src)
    w, h = info["w"], info["h"]
    field = np.stack([np.asarray(Image.fromarray(plate[..., c]).resize((w, h), Image.BILINEAR), np.float32)
                      for c in range(3)], -1)
    Lf = luma(field) + 1.0
    gain_l = ((luma(target) + 1.0) / Lf)[..., None]
    writer = VideoWriter(dst, w, h, info["fps"])
    for i, f in enumerate(read_frames(src, w, h)):
        e = expo[min(i, len(expo) - 1)]
        wb = backdrop_like(f, field)[..., None]
        # backdrop: page colour shaded by its brightness vs the plate (keeps shadows);
        # product: its own colours, with the same local brightness correction
        shade = np.clip((luma(f) + 1.0) / Lf / e, 0.25, 1.6)[..., None]
        writer.write(wb * target[None, None, :] * shade + (1.0 - wb) * f * gain_l / e)
    writer.close()


# ------------------------------------------------------------------ joining
def clip_path(cid: str) -> Path:
    for ext in (".mp4", ".mov", ".webm"):
        p = RAW / f"{cid}{ext}"
        if p.exists():
            return p
    raise FileNotFoundError(f"missing raw clip production/raw/{cid}.mp4")


def join(clips: list[str], out: Path, fps: int, dissolve: float,
         flatten: str | None = None) -> tuple[dict, list[float]]:
    """Normalise clips to one size/fps and chain them with crossfades.
    With flatten (a page colour), each clip is first divided by its backdrop plate.
    Returns (probe of result, start time of each clip in the result)."""
    paths = [clip_path(c) for c in clips]
    if flatten:
        flat = []
        for c, p in zip(clips, paths):
            q = WORK / f"{c}-flat.mp4"
            print(f"    flatten {c}")
            flatten_clip(p, q, flatten)
            flat.append(q)
        paths = flat
    infos = [probe(p) for p in paths]
    W, H = infos[0]["w"] - infos[0]["w"] % 2, infos[0]["h"] - infos[0]["h"] % 2
    args, filt = [], []
    for i, p in enumerate(paths):
        args += ["-i", str(p)]
        filt.append(f"[{i}:v]scale={W}:{H}:flags=lanczos,fps={fps},format=yuv444p,setpts=PTS-STARTPTS[v{i}]")
    starts, t, last = [0.0], infos[0]["dur"], "v0"
    for i in range(1, len(paths)):
        off = t - dissolve
        filt.append(f"[{last}][v{i}]xfade=transition=fade:duration={dissolve}:offset={off:.3f}[x{i}]")
        last, starts = f"x{i}", starts + [off]
        t = off + infos[i]["dur"]
    cmd = ["ffmpeg", "-v", "error", "-y", *args, "-filter_complex", ";".join(filt), "-map", f"[{last}]",
           "-c:v", "libx264", "-crf", "6", "-preset", "medium", "-pix_fmt", "yuv444p", str(out)]
    run(cmd)
    return probe(out), starts


# ------------------------------------------------------------------ grading pass
def grade_video(src: Path, dst: Path, target_hex: str, settled_from: float = 0.0):
    """Grade every frame; return (info, union bbox from settled_from on, last frame, per-frame bboxes)."""
    info = probe(src)
    w, h, n = info["w"], info["h"], max(1, info["frames"])
    target = hex_rgb(target_hex)

    # Scene backdrop estimate from the settled part (opening close-ups have no backdrop).
    samples = []
    for i, f in enumerate(read_frames(src, w, h)):
        if i >= n * settled_from and i % 6 == 0:
            samples.append(border_pixels(f))
    scene_bg = modal_color(np.concatenate(samples))

    writer = VideoWriter(dst, w, h, info["fps"])
    bg = scene_bg.copy()
    coef = None
    box, last, boxes = None, None, []
    for i, f in enumerate(read_frames(src, w, h)):
        # Track exposure flicker per frame when enough backdrop shows at the border.
        bp = border_pixels(f)
        near = bp[np.linalg.norm(bp - scene_bg, axis=1) < 40]
        if len(near) > len(bp) * 0.2:
            bg = bg * 0.6 + near.mean(0) * 0.4
        # Smooth backdrop field per frame, eased over time to avoid flicker.
        c = fit_backdrop(f, bg)
        if c is not None:
            coef = c if coef is None else coef * 0.6 + c * 0.4
        field = eval_backdrop(coef, h, w) if c is not None else bg
        g = grade(f, field, target)
        writer.write(g)
        a, _ = product_weight(f, field)
        fb = bbox_of(a)
        boxes.append(fb)
        if i >= n * settled_from:
            box = union(box, fb)
        last = g
    writer.close()
    print(f"    backdrop {np.round(scene_bg).astype(int).tolist()} -> {target_hex}")
    return probe(dst), (pad_box(box) if box else [0, 0, 1, 1]), last, boxes


# ------------------------------------------------------------------ encoders
def encode_web(src: Path, out_base: Path, max_w: int, loop: bool = False) -> tuple[str, str, dict]:
    info = probe(src)
    w = min(max_w, info["w"]) // 2 * 2
    h = round(info["h"] * w / info["w"]) // 2 * 2
    mp4, webm = out_base.with_suffix(".mp4"), out_base.with_suffix(".webm")
    vf = f"scale={w}:{h}:flags=lanczos,format=yuv420p"
    run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-vf", vf, "-c:v", "libx264", "-preset", "slow",
         "-crf", "20", "-profile:v", "high", "-movflags", "+faststart", "-an", str(mp4)])
    run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-vf", vf, "-c:v", "libvpx-vp9", "-b:v", "0",
         "-crf", "34", "-row-mt", "1", "-deadline", "good", "-cpu-used", "2", "-an", str(webm)])
    return rel(mp4), rel(webm), {"w": w, "h": h}


def rel(p: Path) -> str:
    return p.relative_to(ROOT).as_posix()


def save_webp(arr: np.ndarray, path: Path, size: tuple[int, int] | None = None, q: int = 82) -> None:
    img = Image.fromarray(np.clip(arr + 0.5, 0, 255).astype(np.uint8))
    if size:
        img = img.resize(size, Image.LANCZOS)
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "WEBP", quality=q, method=6)


# ------------------------------------------------------------------ scene builders
def build_reel(name: str, cfg: dict, build: dict) -> dict:
    out = {"ready": True, "variants": {}}
    for vname, vcfg in cfg["variants"].items():
        try:
            [clip_path(c) for c in vcfg["clips"]]
        except FileNotFoundError as e:
            print(f"  skip {name}/{vname}: {e}")
            continue
        print(f"  {name}/{vname}")
        joined = WORK / f"{name}-{vname}-joined.mp4"
        graded = WORK / f"{name}-{vname}-graded.mp4"
        jinfo, starts = join(vcfg["clips"], joined, build["fps"], build["dissolve"])
        ginfo, box, last, _ = grade_video(joined, graded, cfg["bg"], cfg.get("settled_from", 0.9))
        base = MEDIA / name / f"{name}-{vname}"
        base.parent.mkdir(parents=True, exist_ok=True)
        mp4, webm, dims = encode_web(graded, base, 1920 if vname == "landscape" else 1080)
        last_s = np.asarray(Image.fromarray(np.clip(last + .5, 0, 255).astype(np.uint8))
                            .resize((dims["w"], dims["h"]), Image.LANCZOS)).astype(np.float32)
        poster = base.parent / f"{name}-{vname}-end.webp"
        save_webp(last_s, poster, q=86)

        # Title matte: the settled crate and fruit cut out of the very last frame.
        alpha, _ = product_weight(last_s, hex_rgb(cfg["bg"]))
        a_img = Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)) \
            .filter(ImageFilter.GaussianBlur(0.8))
        rgba = Image.fromarray(np.clip(last_s + .5, 0, 255).astype(np.uint8)).convert("RGBA")
        rgba.putalpha(a_img)
        matte = base.parent / f"{name}-{vname}-matte.webp"
        rgba.save(matte, "WEBP", quality=90, method=6)

        # Heap top (title centre line) and crate rim (title cut outside the crate).
        A = np.asarray(a_img) > 128
        x0, x1 = int(box[0] * dims["w"]), int(box[2] * dims["w"])
        tops = []
        for x in range(x0, x1):
            ys = np.where(A[:, x])[0]
            tops.append(ys[0] / dims["h"] if len(ys) else np.nan)
        tops = np.array(tops)
        k = len(tops)
        fruit_top = float(np.nanmedian(tops[int(k * .2):int(k * .8)])) if k else box[1]
        rim = float(np.nanmedian(np.concatenate([tops[int(k * .03):int(k * .09)], tops[int(k * .91):int(k * .97)]]))) if k else fruit_top

        # Page zoom eases from full-screen cover to the safe fit during the pull-back.
        pull_end = (starts[1] + build["dissolve"] / 2) / ginfo["dur"] if len(starts) > 1 else 0.4
        out["variants"][vname] = {
            "w": dims["w"], "h": dims["h"], "mp4": mp4, "webm": webm,
            "poster": rel(poster), "matte": rel(matte), "bbox": box,
            "fruitTop": round(fruit_top, 4), "rimY": round(rim, 4),
            "coverUntil": round(pull_end * 0.5, 4), "blend": round(pull_end * 0.5, 4),
        }
    if not out["variants"]:
        return {"ready": False}
    return out


def build_frames(name: str, cfg: dict, build: dict) -> dict:
    print(f"  {name}")
    joined = WORK / f"{name}-joined.mp4"
    graded = WORK / f"{name}-graded.mp4"
    jinfo, starts = join(cfg["clips"], joined, build["fps"], build["dissolve"],
                         cfg["bg"] if cfg.get("flatten") else None)
    # bbox_from > 0 sizes the product by its settled end state (e.g. the sealed
    # jar) so a pour entering from the top edge does not shrink it.
    ginfo, box, _, _ = grade_video(joined, graded, cfg["bg"], cfg.get("bbox_from", 0.0))
    w, h, fps, dur = ginfo["w"], ginfo["h"], ginfo["fps"], ginfo["dur"]
    step = fps / cfg.get("frame_fps", 18)
    picks = set(int(round(i * step)) for i in range(int(ginfo["frames"] / step) + 1))
    sizes = [s for s in cfg.get("sizes", [1080]) if s <= w] or [w]
    outdir = MEDIA / name
    if outdir.exists():
        shutil.rmtree(outdir)
    n = 0
    for i, f in enumerate(read_frames(graded, w, h)):
        if i not in picks:
            continue
        n += 1
        for s in sizes:
            save_webp(f, outdir / str(s) / f"{n:04d}.webp", (s, round(h * s / w)), q=74)
    print(f"    {n} frames × {len(sizes)} sizes")
    entry = {"ready": True, "w": w, "h": h, "count": n, "sizes": sizes,
             "path": f"media/{name}/{{size}}/{{n}}.webp", "bbox": box}
    if "steps_at" in cfg:
        durs = [probe(clip_path(c))["dur"] for c in cfg["clips"]]
        marks = []
        for cid, frac in cfg["steps_at"]:
            j = cfg["clips"].index(cid)
            marks.append(round((starts[j] + durs[j] * frac) / dur, 4))
        entry["steps"] = marks
    return entry


def build_loop(name: str, cfg: dict, build: dict) -> dict:
    print(f"  {name}")
    joined = WORK / f"{name}-joined.mp4"
    graded = WORK / f"{name}-graded.mp4"
    looped = WORK / f"{name}-looped.mp4"
    join(cfg["clips"], joined, build["fps"], build["dissolve"])
    ginfo, box, _, _ = grade_video(joined, graded, cfg["bg"], 0.0)
    w, h, fps = ginfo["w"], ginfo["h"], ginfo["fps"]
    frames = list(read_frames(graded, w, h))
    L = max(2, int(cfg.get("loop_blend", 0.6) * fps))
    T = len(frames)
    # Seamless loop: the head of the clip is blended in from its tail.
    writer = VideoWriter(looped, w, h, fps)
    for t in range(T - L):
        f = frames[t]
        if t < L:
            a = smoothstep(0, 1, np.float32((t + 1) / (L + 1)))
            f = frames[T - L + t] * (1 - a) + f * a
        writer.write(f)
    writer.close()
    base = MEDIA / name / name
    base.parent.mkdir(parents=True, exist_ok=True)
    mp4, webm, dims = encode_web(looped, base, 1080, loop=True)
    first = frames[T - L]
    poster = base.parent / f"{name}-poster.webp"
    save_webp(first, poster, (dims["w"], dims["h"]), q=86)
    return {"ready": True, "w": dims["w"], "h": dims["h"], "mp4": mp4, "webm": webm,
            "poster": rel(poster), "bbox": box}


BUILDERS = {"reel": build_reel, "frames": build_frames, "loop": build_loop}


# ------------------------------------------------------------------ QC
def contact_sheet(cid: str, cols: int = 6, rows: int = 2) -> Path | None:
    try:
        p = clip_path(cid)
    except FileNotFoundError:
        return None
    info = probe(p)
    n = max(1, info["frames"])
    want = set(int(i * (n - 1) / (cols * rows - 1)) for i in range(cols * rows))
    tw = 320
    th = round(info["h"] * tw / info["w"])
    sheet = Image.new("RGB", (cols * tw, rows * th), "white")
    k = 0
    for i, f in enumerate(read_frames(p, info["w"], info["h"])):
        if i in want:
            im = Image.fromarray(f.astype(np.uint8)).resize((tw, th), Image.LANCZOS)
            sheet.paste(im, ((k % cols) * tw, (k // cols) * th))
            k += 1
    QC.mkdir(parents=True, exist_ok=True)
    out = QC / f"{cid}.jpg"
    sheet.save(out, quality=82)
    return out


def endpoint_check(clip: dict) -> str:
    """Mean difference between the clip's first/last frames and its key stills (lower is better)."""
    try:
        p = clip_path(clip["id"])
    except FileNotFoundError:
        return "no clip"
    info = probe(p)
    frames = list(read_frames(p, info["w"], info["h"]))
    res = []
    for tag, f, sid in (("start", frames[0], clip["start"]), ("end", frames[-1], clip["end"])):
        sp = RAW / f"{sid}.png"
        if not sp.exists():
            res.append(f"{tag}: no still")
            continue
        still = np.asarray(Image.open(sp).convert("RGB").resize((info["w"], info["h"]))).astype(np.float32)
        res.append(f"{tag} Δ{np.abs(still - f).mean():.1f}")
    return ", ".join(res)


# ------------------------------------------------------------------ main
def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("scenes", nargs="*", help="scene names (default: all with clips present)")
    ap.add_argument("--qc", action="store_true", help="only write contact sheets and endpoint checks")
    args = ap.parse_args()

    plan = json.loads(PLAN.read_text())
    build = plan["build"]

    if args.qc:
        for c in plan["clips"]:
            sheet = contact_sheet(c["id"])
            if sheet:
                print(f"{c['id']:4s} {rel(sheet)}  {endpoint_check(c)}")
        return 0

    WORK.mkdir(parents=True, exist_ok=True)
    manifest = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {"scenes": {}}
    todo = args.scenes or list(build["scenes"])
    for name in todo:
        cfg = build["scenes"][name]
        clips = [c for v in cfg.get("variants", {}).values() for c in v["clips"]] or cfg["clips"]
        if not args.scenes and not any((RAW / f"{c}.mp4").exists() for c in clips):
            print(f"- {name}: no raw clips yet")
            continue
        print(f"- {name}")
        manifest["scenes"][name] = BUILDERS[cfg["type"]](name, cfg, build)
    MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"manifest -> {rel(MANIFEST)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
