"""Frames raw phone screenshots for Google Play: 1080x1920 (9:16), blue background, caption on top.

usage: python frame_shots.py <font_dir> <out_dir> <raw.png> "<caption>" [<raw.png> "<caption>" ...]
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFont

FONT_DIR, OUT = sys.argv[1], sys.argv[2]
pairs = list(zip(sys.argv[3::2], sys.argv[4::2]))

W, H = 1080, 1920
TOP, BOT = (30, 124, 220), (9, 74, 146)


def gradient():
    strip = Image.new('RGB', (1, H))
    for y in range(H):
        t = y / (H - 1)
        strip.putpixel((0, y), tuple(round(TOP[k] + (BOT[k] - TOP[k]) * t) for k in range(3)))
    return strip.resize((W, H))


def rounded(im, radius):
    mask = Image.new('L', (im.width * 4, im.height * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, mask.width - 1, mask.height - 1], radius * 4, fill=255)
    out = im.convert('RGBA')
    out.putalpha(mask.resize(im.size, Image.LANCZOS))
    return out


font = ImageFont.truetype(os.path.join(FONT_DIR, 'inter_bold.ttf'), 64)
os.makedirs(OUT, exist_ok=True)
for i, (raw, caption) in enumerate(pairs, 1):
    bg = gradient().convert('RGBA')
    d = ImageDraw.Draw(bg)
    lines = caption.split('|')
    y = 110
    for line in lines:
        w = d.textlength(line, font=font)
        d.text(((W - w) / 2, y), line, font=font, fill=(255, 255, 255))
        y += 82
    shot = Image.open(raw).convert('RGB')
    top = y + 60
    avail_h = H - top
    scale = min((W - 160) / shot.width, avail_h / shot.height)
    shot = shot.resize((round(shot.width * scale), round(shot.height * scale)), Image.LANCZOS)
    x = (W - shot.width) // 2
    # Soft shadow, then the screenshot with rounded corners, bleeding off the bottom edge.
    shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle([x - 6, top - 2, x + shot.width + 6, top + shot.height + 40], 44,
                                             fill=(0, 0, 0, 70))
    bg.alpha_composite(shadow)
    bg.alpha_composite(rounded(shot, 40), (x, top))
    name = os.path.join(OUT, f'screenshot-{i}.png')
    bg.convert('RGB').save(name)
    print(name)
