#!/usr/bin/env python3
"""
Deterministic die-cut papercraft post-processing for qi-hustle-3d.

Modes:
  - diecut_standee : rembg cutout -> tight crop -> 74% height scale -> bottom aligned to y=round(h*224/256)
                     (reserves ~140px clean top headroom on 1024x1024 for tall hats/crowns)
  - diecut_token   : rembg cutout -> tight crop -> 80% fit -> centered
  - scene_bg       : resize/crop to target dimensions + clamp near-black pixels to #221710
  - tile_texture   : resize/crop to target dimensions + clamp near-black pixels to #221710

All modes clamp near-pure-black pixels (R < 28, G < 20, B < 14) to warm dark espresso (#221710)
so #000000 never appears in output assets.
"""

from __future__ import annotations

import argparse
import math
import os
import sys
import tempfile
from typing import Tuple

import numpy as np
from PIL import Image, ImageFilter
from scipy.ndimage import distance_transform_edt, label

CREAM_BORDER_RGB = (255, 248, 238)  # #FFF8EE
INK_OUTLINE_RGB = (74, 53, 37)      # #4A3525
WARM_BLACK_RGB = (34, 23, 16)       # #221710


def clamp_near_black(rgba: np.ndarray) -> np.ndarray:
    """Clamp opaque/semi-opaque near-pure-black pixels (R<28, G<20, B<14) to #221710."""
    out = rgba.copy()
    mask = (
        (out[..., 3] > 0)
        & (out[..., 0] < 28)
        & (out[..., 1] < 20)
        & (out[..., 2] < 14)
    )
    out[mask, 0] = WARM_BLACK_RGB[0]
    out[mask, 1] = WARM_BLACK_RGB[1]
    out[mask, 2] = WARM_BLACK_RGB[2]
    return out


def remove_background(img: Image.Image, skip_rembg: bool = False) -> Image.Image:
    """Remove background with rembg, or preserve existing alpha if transparent or skipped."""
    rgba = img.convert("RGBA")
    alpha = np.array(rgba)[..., 3]
    has_meaningful_alpha = bool(np.any(alpha < 16) and np.any(alpha > 200))
    if skip_rembg or has_meaningful_alpha:
        return rgba

    try:
        from rembg import remove  # type: ignore
    except ImportError as exc:
        raise RuntimeError(
            "rembg is required for opaque inputs unless --skip-rembg is set"
        ) from exc

    return remove(rgba).convert("RGBA")


def crop_tight_alpha(rgba: Image.Image, threshold: int = 16) -> Image.Image:
    """Crop image tightly to non-transparent bounding box."""
    arr = np.array(rgba)
    ys, xs = np.where(arr[..., 3] > threshold)
    if len(xs) == 0 or len(ys) == 0:
        return rgba
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    return rgba.crop((x0, y0, x1, y1))


def keep_largest_component(rgba: Image.Image, threshold: int = 16) -> Image.Image:
    """Keep strictly the largest connected foreground component (top_k=1) to eliminate detached blobs."""
    arr = np.array(rgba, dtype=np.uint8)
    fg = arr[..., 3] > threshold
    if not np.any(fg):
        return rgba
    labeled, num_features = label(fg)
    if num_features <= 1:
        return rgba
    counts = np.bincount(labeled.ravel())
    counts[0] = 0  # background
    largest_id = int(np.argmax(counts))
    keep_mask = labeled == largest_id
    out = arr.copy()
    out[~keep_mask, 3] = 0
    return Image.fromarray(out, mode="RGBA")


def apply_diecut_border_and_shadow(
    canvas: Image.Image,
    target_w: int,
    target_h: int,
    border_style: str = "none",
) -> Image.Image:
    """
    Add deterministic cream cardstock inner border (#FFF8EE) and warm espresso outer ink line (#4A3525)
    when border_style is 'slim' or 'classic'. When 'none' (Live-3D tactile default), returns canvas unchanged.
    """
    if border_style == "none":
        return canvas

    arr = np.array(canvas, dtype=np.uint8)
    alpha = arr[..., 3]
    fg_mask = alpha > 24

    if not np.any(fg_mask):
        return canvas

    if border_style == "slim":
        cream_px = max(2, round(target_w * 0.006))
        ink_px = max(1, round(target_w * 0.003))
    else:
        cream_px = max(3, round(target_w * 0.012))
        ink_px = max(2, round(target_w * 0.0055))

    # Distance from foreground mask for smooth anti-aliased borders
    dist = distance_transform_edt(~fg_mask)

    cream_r = float(cream_px)
    ink_r = float(cream_px + ink_px)

    # Layer 1: Soft contact shadow offset downward
    shadow_offset_y = max(2, round(target_h * 0.008))
    outer_mask = dist <= ink_r
    shadow_mask = np.zeros_like(alpha, dtype=np.float32)
    if shadow_offset_y < target_h:
        shadow_mask[shadow_offset_y:, :] = outer_mask[:-shadow_offset_y, :].astype(np.float32)
    shadow_img = Image.fromarray((shadow_mask * 72).astype(np.uint8), mode="L")
    shadow_img = shadow_img.filter(ImageFilter.GaussianBlur(radius=max(2, round(target_w * 0.008))))
    shadow_rgba = Image.new("RGBA", (target_w, target_h), (74, 53, 37, 0))
    shadow_rgba.putalpha(shadow_img)

    # Layer 2: Outer espresso ink (#4A3525) + Cream cardstock (#FFF8EE)
    border_arr = np.zeros((target_h, target_w, 4), dtype=np.uint8)

    # Smooth edge for outer ink
    ink_alpha = np.clip((ink_r + 0.75 - dist) / 1.5, 0.0, 1.0)
    cream_mix = np.clip((cream_r + 0.5 - dist) / 1.0, 0.0, 1.0)

    border_arr[..., 0] = np.round(
        INK_OUTLINE_RGB[0] * (1.0 - cream_mix) + CREAM_BORDER_RGB[0] * cream_mix
    ).astype(np.uint8)
    border_arr[..., 1] = np.round(
        INK_OUTLINE_RGB[1] * (1.0 - cream_mix) + CREAM_BORDER_RGB[1] * cream_mix
    ).astype(np.uint8)
    border_arr[..., 2] = np.round(
        INK_OUTLINE_RGB[2] * (1.0 - cream_mix) + CREAM_BORDER_RGB[2] * cream_mix
    ).astype(np.uint8)
    border_arr[..., 3] = np.round(ink_alpha * 255.0).astype(np.uint8)

    border_img = Image.fromarray(border_arr, mode="RGBA")

    # Composite: shadow -> cardstock+ink border -> original subject
    composed = Image.alpha_composite(shadow_rgba, border_img)
    composed = Image.alpha_composite(composed, canvas)
    return composed


def process_diecut(
    img: Image.Image,
    mode: str,
    target_w: int,
    target_h: int,
    skip_rembg: bool = False,
    preserve_canvas: bool = False,
    border_style: str = "none",
    single_component: bool = False,
) -> Image.Image:
    """Process diecut_standee or diecut_token."""
    cutout = remove_background(img, skip_rembg=skip_rembg)
    if single_component:
        cutout = keep_largest_component(cutout)

    if preserve_canvas and mode == "diecut_standee":
        if cutout.size != (target_w, target_h):
            cutout = cutout.resize((target_w, target_h), Image.Resampling.LANCZOS)
        arr = np.array(cutout, dtype=np.uint8)
        ys = np.where(arr[..., 3] > 24)[0]
        canvas = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
        if len(ys) > 0:
            pivot_y = round(target_h * 224 / 256)
            bottom_y = int(ys.max())
            dy = pivot_y - bottom_y
            # Only micro-snap feet to y=896 if within +/-24px, without altering head/torso scale
            if abs(dy) <= 24 and dy != 0:
                canvas.paste(cutout, (0, dy), cutout)
            else:
                canvas = cutout
        with_border = apply_diecut_border_and_shadow(canvas, target_w, target_h, border_style=border_style)
        clamped = clamp_near_black(np.array(with_border, dtype=np.uint8))
        return Image.fromarray(clamped, mode="RGBA")

    cropped = crop_tight_alpha(cutout)

    cw, ch = cropped.size
    if cw <= 0 or ch <= 0:
        return Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))

    # Reserve border room only when border_style != "none"
    border_pad = max(4, round(target_w * 0.01)) if border_style == "none" else max(10, round(target_w * 0.032))
    # Standees use 0.74 vertical fit for generous top headroom (~140px on 1024x1024) for tall hats/crowns
    fit_ratio = 0.74 if mode == "diecut_standee" else 0.80
    desired_h = round(target_h * fit_ratio)
    max_w = target_w - border_pad * 2

    if mode == "diecut_standee":
        # Bottom aligned to y = round(height * 224 / 256)
        pivot_y = round(target_h * 224 / 256)
        max_h_above_pivot = pivot_y - border_pad
        desired_h = min(desired_h, max_h_above_pivot)
    else:
        desired_h = min(desired_h, target_h - border_pad * 2)

    scale = min(desired_h / float(ch), max_w / float(cw))
    new_w = max(1, round(cw * scale))
    new_h = max(1, round(ch * scale))

    resized = cropped.resize((new_w, new_h), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
    paste_x = (target_w - new_w) // 2
    if mode == "diecut_standee":
        pivot_y = round(target_h * 224 / 256)
        paste_y = max(border_pad, pivot_y - new_h)
    else:
        paste_y = (target_h - new_h) // 2

    canvas.paste(resized, (paste_x, paste_y), resized)
    with_border = apply_diecut_border_and_shadow(canvas, target_w, target_h, border_style=border_style)
    clamped = clamp_near_black(np.array(with_border, dtype=np.uint8))
    return Image.fromarray(clamped, mode="RGBA")


def process_fullframe(
    img: Image.Image,
    target_w: int,
    target_h: int,
) -> Image.Image:
    """Process scene_bg or tile_texture: cover-fit crop/resize + clamp near-black."""
    rgba = img.convert("RGBA")
    src_w, src_h = rgba.size
    if src_w != target_w or src_h != target_h:
        scale = max(target_w / float(src_w), target_h / float(src_h))
        rw = max(target_w, math.ceil(src_w * scale))
        rh = max(target_h, math.ceil(src_h * scale))
        resized = rgba.resize((rw, rh), Image.Resampling.LANCZOS)
        left = (rw - target_w) // 2
        top = (rh - target_h) // 2
        rgba = resized.crop((left, top, left + target_w, top + target_h))

    clamped = clamp_near_black(np.array(rgba, dtype=np.uint8))
    return Image.fromarray(clamped, mode="RGBA")


def process_image(
    input_path: str,
    output_path: str,
    mode: str,
    width: int,
    height: int,
    skip_rembg: bool = False,
    preserve_canvas: bool = False,
    border_style: str = "none",
    single_component: bool = False,
) -> None:
    img = Image.open(input_path)
    if mode in ("diecut_standee", "diecut_token"):
        out = process_diecut(
            img,
            mode,
            width,
            height,
            skip_rembg=skip_rembg,
            preserve_canvas=preserve_canvas,
            border_style=border_style,
            single_component=single_component,
        )
    elif mode in ("scene_bg", "tile_texture"):
        out = process_fullframe(img, width, height)
    else:
        raise ValueError(f"Unsupported mode: {mode}")

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    out.save(output_path, format="WEBP", quality=92, method=6)


def run_self_test() -> int:
    """Verify post-processing on a synthetic PNG across all 4 modes."""
    with tempfile.TemporaryDirectory() as tmpdir:
        src_png = os.path.join(tmpdir, "synthetic.png")
        # Synthetic transparent-bg subject with pure black (#000000) & warm orange pixels
        synth = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
        arr = np.array(synth)
        arr[100:420, 160:350] = (244, 185, 66, 255)
        arr[180:220, 200:310] = (0, 0, 0, 255)  # pure black to verify clamping
        Image.fromarray(arr, mode="RGBA").save(src_png)

        cases: list[Tuple[str, int, int]] = [
            ("diecut_standee", 1024, 1024),
            ("diecut_token", 512, 512),
            ("scene_bg", 1536, 864),
            ("tile_texture", 512, 512),
        ]
        for mode, w, h in cases:
            out_webp = os.path.join(tmpdir, f"out_{mode}.webp")
            process_image(src_png, out_webp, mode, w, h, skip_rembg=True)
            res = Image.open(out_webp).convert("RGBA")
            assert res.size == (w, h), f"{mode} size mismatch: {res.size}"
            res_arr = np.array(res)
            pure_black = np.any(
                (res_arr[..., 3] > 0)
                & (res_arr[..., 0] == 0)
                & (res_arr[..., 1] == 0)
                & (res_arr[..., 2] == 0)
            )
            assert not pure_black, f"{mode} contains #000000 pixels!"

        # Verify standee bottom alignment near y = round(1024 * 224 / 256) = 896
        standee_out = Image.open(os.path.join(tmpdir, "out_diecut_standee.webp")).convert("RGBA")
        s_arr = np.array(standee_out)
        ys = np.where(s_arr[..., 3] > 128)[0]
        assert len(ys) > 0
        expected_pivot_y = round(1024 * 224 / 256)
        assert abs(int(ys.max()) - expected_pivot_y) <= 28, (
            f"standee bottom {ys.max()} too far from pivot {expected_pivot_y}"
        )
        # Verify generous top headroom (~140px+ above crown on 1024x1024 with 0.74 height fit)
        assert int(ys.min()) >= 130, f"standee top {ys.min()} leaves insufficient headroom"

        # Verify --preserve-canvas keeps exact mannequin registration & micro-snaps feet
        pc_src = os.path.join(tmpdir, "pc_src.png")
        pc_img = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
        pc_arr = np.array(pc_img)
        pc_arr[200:884, 380:644] = (240, 190, 150, 255)  # feet at y=883 (within 24px of 896)
        Image.fromarray(pc_arr, mode="RGBA").save(pc_src)
        pc_out = os.path.join(tmpdir, "pc_out.webp")
        process_image(pc_src, pc_out, "diecut_standee", 1024, 1024, skip_rembg=True, preserve_canvas=True)
        pc_res = Image.open(pc_out).convert("RGBA")
        assert pc_res.size == (1024, 1024)
        pc_ys = np.where(np.array(pc_res)[..., 3] > 200)[0]
        assert abs(int(pc_ys.max()) - expected_pivot_y) <= 18

        # Verify --single-component removes detached islands and --border-style none skips cream border
        sc_src = os.path.join(tmpdir, "sc_src.png")
        sc_img = np.zeros((512, 512, 4), dtype=np.uint8)
        sc_img[120:380, 160:350] = (220, 160, 100, 255)  # main body
        sc_img[20:40, 20:40] = (255, 255, 255, 255)      # detached island
        Image.fromarray(sc_img, mode="RGBA").save(sc_src)
        sc_out = os.path.join(tmpdir, "sc_out.webp")
        process_image(
            sc_src,
            sc_out,
            "diecut_token",
            512,
            512,
            skip_rembg=True,
            border_style="none",
            single_component=True,
        )
        sc_res = np.array(Image.open(sc_out).convert("RGBA"))
        # Top-left corner should remain completely transparent (no detached island)
        assert np.all(sc_res[:60, :60, 3] == 0), "Detached island was not removed by single_component"

    print("postprocess_diecut.py self-test PASSED (all 4 modes + preserve-canvas + border-style none + single-component).")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Die-cut papercraft post-processor")
    parser.add_argument("--input", help="Input PNG/WEBP path")
    parser.add_argument("--output", help="Output WEBP path")
    parser.add_argument(
        "--mode",
        choices=["diecut_standee", "diecut_token", "scene_bg", "tile_texture"],
        default="diecut_token",
    )
    parser.add_argument("--width", type=int, default=512)
    parser.add_argument("--height", type=int, default=512)
    parser.add_argument("--skip-rembg", action="store_true")
    parser.add_argument("--preserve-canvas", action="store_true")
    parser.add_argument(
        "--border-style",
        choices=["none", "slim", "classic"],
        default="none",
    )
    parser.add_argument("--single-component", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        return run_self_test()

    if not args.input or not args.output:
        parser.error("--input and --output are required unless --self-test is set")

    process_image(
        args.input,
        args.output,
        args.mode,
        args.width,
        args.height,
        skip_rembg=args.skip_rembg,
        preserve_canvas=args.preserve_canvas,
        border_style=args.border_style,
        single_component=args.single_component,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
