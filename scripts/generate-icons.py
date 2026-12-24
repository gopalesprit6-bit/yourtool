#!/usr/bin/env python3
"""Generate YourTool PNG icons and the Open Graph image from the YT mark.

The mark is drawn with the same geometry as public/favicon.svg (a white Y
and an amber T on the brand teal), so the SVG and the PNGs always match.
PNG files are binary and cannot travel through every editing tool, so the
"Generate icons" GitHub Actions workflow runs this script and commits the
results whenever the mark or this script changes. It can also be run by
hand:  pip install pillow && python3 scripts/generate-icons.py

Outputs (all under public/):
  icons/icon-192.png          PWA icon
  icons/icon-512.png          PWA icon
  icons/icon-maskable-512.png PWA maskable icon (mark inside the safe zone)
  icons/apple-touch-icon.png  180x180, full bleed for iOS home screens
  og-image.png                1200x630 social sharing image
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

TEAL = (15, 82, 87)        # #0f5257
TEAL_DARK = (10, 58, 62)   # #0a3a3e
WHITE = (255, 255, 255)
AMBER = (232, 163, 61)     # #e8a33d
PALE = (207, 228, 228)     # #cfe4e4

PUBLIC = Path(__file__).resolve().parent.parent / "public"
SS = 4  # supersampling factor, for smooth edges


def draw_mark(draw, box, width_scale=1.0):
    """Draw the YT mark inside box=(x, y, size) using favicon.svg geometry."""
    x, y, size = box
    unit = size / 64.0
    width = max(1, round(6.5 * unit * width_scale))

    def pt(px, py):
        return (x + px * unit, y + py * unit)

    # Y (white): two arms meeting, then the stem.
    draw.line([pt(14, 17), pt(22, 29), pt(30, 17)], fill=WHITE, width=width, joint="curve")
    draw.line([pt(22, 29), pt(22, 47)], fill=WHITE, width=width)
    # T (amber): bar, then stem.
    draw.line([pt(37, 17), pt(51, 17)], fill=AMBER, width=width)
    draw.line([pt(44, 17), pt(44, 47)], fill=AMBER, width=width)
    # Round caps: PIL lines are square-ended, so stamp a disc on each end.
    radius = width / 2
    for px, py, colour in [
        (14, 17, WHITE), (30, 17, WHITE), (22, 47, WHITE),
        (37, 17, AMBER), (51, 17, AMBER), (44, 47, AMBER),
    ]:
        cx, cy = pt(px, py)
        draw.ellipse([cx - radius, cy - radius, cx + radius, cy + radius], fill=colour)


def icon(size, maskable=False, full_bleed=False):
    canvas = size * SS
    img = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    if maskable or full_bleed:
        # No rounded corners: the platform applies its own mask/shape.
        draw.rectangle([0, 0, canvas, canvas], fill=TEAL)
    else:
        draw.rounded_rectangle([0, 0, canvas, canvas], radius=14 / 64 * canvas, fill=TEAL)
    if maskable:
        # Keep the mark inside the central 80% safe zone.
        inset = canvas * 0.14
        draw_mark(draw, (inset, inset, canvas - 2 * inset))
    else:
        draw_mark(draw, (0, 0, canvas))
    return img.resize((size, size), Image.LANCZOS)


def load_font(size, bold=True):
    names = [
        "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold
        else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" if bold
        else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ]
    for name in names:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default(size=size)


def og_image():
    width, height = 1200 * 2, 630 * 2
    img = Image.new("RGB", (width, height), TEAL)
    draw = ImageDraw.Draw(img)
    # Mark tile, same layout as public/og-image.svg.
    tile_x, tile_y, tile = 150 * 2, 165 * 2, 300 * 2
    draw.rounded_rectangle(
        [tile_x, tile_y, tile_x + tile, tile_y + tile],
        radius=14 / 64 * tile, fill=TEAL_DARK,
    )
    draw_mark(draw, (tile_x, tile_y, tile))
    draw.text((520 * 2, 205 * 2), "YourTool", font=load_font(96 * 2), fill=WHITE)
    draw.text((524 * 2, 330 * 2), "Free PDF and everyday tools",
              font=load_font(36 * 2, bold=False), fill=PALE)
    draw.text((524 * 2, 385 * 2), "that run in your browser",
              font=load_font(36 * 2, bold=False), fill=PALE)
    return img.resize((1200, 630), Image.LANCZOS)


def main():
    icons = PUBLIC / "icons"
    icons.mkdir(parents=True, exist_ok=True)
    outputs = {
        icons / "icon-192.png": icon(192),
        icons / "icon-512.png": icon(512),
        icons / "icon-maskable-512.png": icon(512, maskable=True),
        icons / "apple-touch-icon.png": icon(180, full_bleed=True),
        PUBLIC / "og-image.png": og_image(),
    }
    for path, img in outputs.items():
        img.save(path, "PNG", optimize=True)
        print(f"wrote {path.relative_to(PUBLIC.parent)} {img.size[0]}x{img.size[1]}")


if __name__ == "__main__":
    main()
