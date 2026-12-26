"""Draws the Altitude Alarm icon (an alarm clock with stairs and a down arrow in its face)
and every image made from it.

usage: python make_icons.py <out_dir> <font_dir> [preview]
"""
import math
import os
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFont

OUT = sys.argv[1]
FONT_DIR = sys.argv[2]
PREVIEW = len(sys.argv) > 3

SS = 4  # supersampling factor for smooth edges

BLUE_TOP = (30, 124, 220)  # gradient, top
BLUE_BOT = (9, 74, 146)  # gradient, bottom
BLUE = (11, 92, 173)  # #0B5CAD, the app's primary colour


def gradient(w, h, top=BLUE_TOP, bot=BLUE_BOT, horizontal=False):
    n = w if horizontal else h
    strip = Image.new('RGB', (n, 1) if horizontal else (1, n))
    for i in range(n):
        t = i / max(1, n - 1)
        c = tuple(round(top[k] + (bot[k] - top[k]) * t) for k in range(3))
        strip.putpixel((i, 0) if horizontal else (0, i), c)
    return strip.resize((w, h))


def glyph(w, h, cx, cy, r):
    """The glyph as an L mask (255 = white), at supersampled size. r = clock body radius."""
    m = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(m)

    def pt(x, y):
        return (cx + x * r, cy + y * r)

    def disc(x, y, rad, fill, draw=d):
        draw.ellipse([cx + (x - rad) * r, cy + (y - rad) * r, cx + (x + rad) * r, cy + (y + rad) * r], fill=fill)

    # Bells, separated from the body by a gap.
    for s in (-1, 1):
        a = math.radians(43)
        disc(s * math.sin(a) * 1.03, -math.cos(a) * 1.03, 0.40, 255)
    disc(0, 0, 1.13, 0)

    # Legs, attached to the body.
    for s in (-1, 1):
        a = math.radians(142)
        x1, y1 = s * math.sin(a) * 0.80, -math.cos(a) * 0.80
        x2, y2 = s * math.sin(a) * 1.30, -math.cos(a) * 1.30
        d.line([pt(x1, y1), pt(x2, y2)], fill=255, width=round(0.18 * r))
        disc(x2, y2, 0.09, 255)

    # Body ring and face.
    disc(0, 0, 1.0, 255)
    disc(0, 0, 0.79, 0)

    # Stairs going down to the right, clipped to the face.
    stairs = Image.new('L', (w, h), 0)
    steps = [(-1, -0.26), (-0.36, -0.26), (-0.36, 0.0), (-0.02, 0.0), (-0.02, 0.26), (0.32, 0.26),
             (0.32, 0.52), (1, 0.52), (1, 1), (-1, 1)]
    ImageDraw.Draw(stairs).polygon([pt(x, y) for x, y in steps], fill=255)
    face = Image.new('L', (w, h), 0)
    disc(0, 0, 0.79, 255, ImageDraw.Draw(face))
    m = ImageChops.lighter(m, ImageChops.multiply(stairs, face))

    # Down arrow above the lower steps.
    ax, top, tip, half_w, head_h = 0.40, -0.50, 0.08, 0.075, 0.24
    d = ImageDraw.Draw(m)
    d.rectangle([pt(ax - half_w, top), pt(ax + half_w, tip - head_h + 0.02)], fill=255)
    d.ellipse([pt(ax - half_w, top - half_w), pt(ax + half_w, top + half_w)], fill=255)
    d.polygon([pt(ax - 0.21, tip - head_h), pt(ax + 0.21, tip - head_h), pt(ax, tip)], fill=255)
    return m


def render_mask(size, r_frac, cy_frac=0.5):
    S = size * SS
    m = glyph(S, S, S / 2, S * cy_frac, S * r_frac)
    return m.resize((size, size), Image.LANCZOS)


def on_background(size, r_frac):
    bg = gradient(size, size).convert('RGBA')
    white = Image.new('RGBA', (size, size), (255, 255, 255, 255))
    bg.paste(white, (0, 0), render_mask(size, r_frac))
    return bg


def white_on_clear(size, r_frac, color=(255, 255, 255)):
    im = Image.new('RGBA', (size, size), color + (0,))
    im.putalpha(render_mask(size, r_frac))
    return im


def feature_graphic():
    W, H = 1024, 500
    S = SS
    bg = gradient(W, H, BLUE_TOP, BLUE_BOT).convert('RGBA')
    m = glyph(W * S, H * S, 250 * S, 250 * S, 112 * S).resize((W, H), Image.LANCZOS)
    bg.paste(Image.new('RGBA', (W, H), (255, 255, 255, 255)), (0, 0), m)
    d = ImageDraw.Draw(bg)
    title = ImageFont.truetype(os.path.join(FONT_DIR, 'inter_bold.ttf'), 76)
    sub = ImageFont.truetype(os.path.join(FONT_DIR, 'inter_medium.ttf'), 36)
    x = 448
    d.text((x, 150), 'Altitude Alarm', font=title, fill=(255, 255, 255))
    d.text((x, 262), 'Stops only when you', font=sub, fill=(222, 236, 252))
    d.text((x, 310), 'walk to another floor.', font=sub, fill=(222, 236, 252))
    return bg.convert('RGB')


os.makedirs(OUT, exist_ok=True)
if PREVIEW:
    on_background(512, 0.25).save(os.path.join(OUT, 'preview-icon.png'))
    # How launchers show the adaptive icon: background + foreground, circle mask.
    fg = white_on_clear(512, 0.21)
    launcher = gradient(512, 512).convert('RGBA')
    launcher.alpha_composite(fg)
    circle = Image.new('L', (512 * SS, 512 * SS), 0)
    rr = 512 * SS * 0.333
    ImageDraw.Draw(circle).ellipse([256 * SS - rr, 256 * SS - rr, 256 * SS + rr, 256 * SS + rr], fill=255)
    launcher.putalpha(circle.resize((512, 512), Image.LANCZOS))
    launcher.save(os.path.join(OUT, 'preview-launcher.png'))
    feature_graphic().save(os.path.join(OUT, 'preview-feature.png'))
else:
    assets = os.path.join(OUT, 'assets')
    store = os.path.join(OUT, 'play-store', 'graphics')
    os.makedirs(store, exist_ok=True)
    on_background(1024, 0.25).convert('RGB').save(os.path.join(assets, 'icon.png'))
    gradient(512, 512).save(os.path.join(assets, 'android-icon-background.png'))
    white_on_clear(512, 0.21).save(os.path.join(assets, 'android-icon-foreground.png'))
    white_on_clear(432, 0.21).save(os.path.join(assets, 'android-icon-monochrome.png'))
    white_on_clear(1024, 0.21).save(os.path.join(assets, 'splash-icon.png'))
    white_on_clear(48, 0.25, BLUE).save(os.path.join(assets, 'favicon.png'))
    on_background(512, 0.25).convert('RGB').save(os.path.join(store, 'icon-512.png'))
    feature_graphic().save(os.path.join(store, 'feature-graphic-1024x500.png'))
print('done')
