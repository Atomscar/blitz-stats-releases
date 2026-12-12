#!/usr/bin/env python3
"""ПИ 2.2.8: генерация брендовых ассетов установщика и иконок.

Источник — EMBERCHARGE emblem (чёрный фон, золотые звёзды, лента
BLITZ STATS). По умолчанию мастером служит assets/icon.png: если он уже
прозрачный (повторный запуск), он сначала кладётся на чёрный фон, поэтому
генератор идемпотентен. Фон установщика — assets/offline/backgrounds/
emblem_4k.jpg (тот же emblem background, что в приложении).

Выходы (в assets/):
  icon.png / logo.png   — полная эмблема с прозрачным фоном, 512x512
  icon.ico              — 16/20/24/32/40/48 упрощённый медальон (кольцо,
                          танк, крупная золотая звезда, без ленты),
                          64/128/256 полная эмблема; все с прозрачностью
  tray-icon.png         — медальон 32x32 для трея
  install-welcome.bmp   — sidebar MUI 164x314 (welcome/finish + uninstall)
  install-header.bmp    — header MUI 150x57 (все внутренние страницы)

Запуск: python3 tools/make-installer-assets.py [--master path]
Требуется Pillow. Порядок записи важен: icon.png пишется раньше BMP —
тест-доказательство ПИ сверяет, что BMP не старше текущей эмблемы.
"""
import argparse
import io
import math
import os
import struct
import sys
from collections import deque

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

TOOLS = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(TOOLS, '..', 'assets')
ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]
SMALL_MAX = 48  # <=48: упрощённый медальон, лента там нечитаема


def key_black(im, thresh=26, feather=54):
    """Прозрачность фона: flood-fill от краёв по почти-чёрному.

    Тёмные детали внутри кольца (танк, дым) не трогаются — они не связаны
    с краем. Свечение вокруг эмблемы получает частичную альфу по яркости.
    """
    w, h = im.size
    px = im.load()
    lum = [[max(px[x, y]) for x in range(w)] for y in range(h)]
    limit = thresh + feather
    seen = [[False] * w for _ in range(h)]
    dq = deque()
    seeds = [(x, 0) for x in range(w)] + [(x, h - 1) for x in range(w)]
    seeds += [(0, y) for y in range(h)] + [(w - 1, y) for y in range(h)]
    for x, y in seeds:
        if lum[y][x] < limit and not seen[y][x]:
            seen[y][x] = True
            dq.append((x, y))
    while dq:
        x, y = dq.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h and not seen[ny][nx] and lum[ny][nx] < limit:
                seen[ny][nx] = True
                dq.append((nx, ny))
    out = Image.new('RGBA', (w, h))
    op = out.load()
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            if seen[y][x]:
                a = int(255 * max(0.0, min(1.0, (lum[y][x] - thresh) / feather)))
                op[x, y] = (r, g, b, a)
            else:
                op[x, y] = (r, g, b, 255)
    return out


def star_points(cx, cy, r_out):
    pts = []
    for i in range(10):
        r = r_out if i % 2 == 0 else r_out * 0.45
        ang = -math.pi / 2 + i * math.pi / 5
        pts.append((cx + r * math.cos(ang), cy + r * math.sin(ang)))
    return pts


def medallion(master):
    """Упрощённый знак для малых размеров: кольцо с танком и взрывом,
    золотая окантовка и крупная звезда сверху, без ленты с текстом."""
    crop = master.crop((70, 46, 442, 418)).resize((512, 512), Image.LANCZOS)
    crop = ImageEnhance.Contrast(crop).enhance(1.12)
    crop = ImageEnhance.Color(crop).enhance(1.12)
    med = crop.convert('RGBA')
    mask = Image.new('L', (512, 512), 0)
    ImageDraw.Draw(mask).ellipse([6, 6, 506, 506], fill=255)
    med.putalpha(mask.filter(ImageFilter.GaussianBlur(2)))
    d = ImageDraw.Draw(med)
    d.ellipse([8, 8, 504, 504], outline=(212, 160, 52, 255), width=16)
    d.ellipse([22, 22, 490, 490], outline=(90, 58, 16, 255), width=5)
    d.polygon(star_points(256, 64, 58), fill=(255, 194, 51, 255),
              outline=(120, 74, 10, 255), width=6)
    return med


def render_icon(size, full, med):
    src = med if size <= SMALL_MAX else full
    im = src.resize((size, size), Image.LANCZOS)
    if size <= SMALL_MAX:
        alpha = im.split()[3]
        rgb = ImageEnhance.Contrast(im.convert('RGB')).enhance(1.1)
        rgb = rgb.filter(ImageFilter.UnsharpMask(radius=1, percent=120, threshold=1))
        im = rgb.convert('RGBA')
        im.putalpha(alpha)
    return im


def write_ico(path, images):
    """ICO с PNG-записями (Vista+): свой арт на каждый размер."""
    payloads = []
    for im in images:
        buf = io.BytesIO()
        im.save(buf, 'PNG')
        payloads.append(buf.getvalue())
    header = struct.pack('<HHH', 0, 1, len(images))
    offset = 6 + 16 * len(images)
    entries = b''
    for im, data in zip(images, payloads):
        s = im.size[0]
        entries += struct.pack('<BBBBHHII', s % 256, s % 256, 0, 0, 1, 32,
                               len(data), offset)
        offset += len(data)
    with open(path, 'wb') as f:
        f.write(header + entries + b''.join(payloads))


def welcome_bmp(full, bg_path):
    """Sidebar 164x314: emblem background + полная эмблема, без обрезки."""
    ss = 4
    w, h = 164 * ss, 314 * ss
    bg = Image.open(bg_path).convert('RGB')
    # центральный вертикальный кроп фона, затемнение и размытие:
    # эмблема поверх читается, фон не спорит с ней
    bw = int(bg.size[1] * w / h)
    x0 = (bg.size[0] - bw) // 2
    bg = bg.crop((x0, 0, x0 + bw, bg.size[1])).resize((w, h), Image.LANCZOS)
    bg = ImageEnhance.Brightness(bg).enhance(0.42).filter(ImageFilter.GaussianBlur(28))
    # градиент к чёрному внизу — арт на всю высоту, без чёрной полосы-обрыва
    grad = Image.new('L', (1, h))
    for y in range(h):
        grad.putpixel((0, y), int(255 * (1 - 0.75 * max(0.0, (y / h - 0.55) / 0.45))))
    black = Image.new('RGB', (w, h), (0, 0, 0))
    canvas = Image.composite(bg, black, grad.resize((w, h))).convert('RGBA')
    emblem_w = int(w * 0.94)
    emblem = full.resize((emblem_w, emblem_w), Image.LANCZOS)
    canvas.alpha_composite(emblem, ((w - emblem_w) // 2, int(h * 0.045)))
    d = ImageDraw.Draw(canvas)
    line_y = int(h * 0.045) + emblem_w + int(26 * ss)
    d.line([(int(w * 0.18), line_y), (int(w * 0.82), line_y)],
           fill=(212, 160, 52, 255), width=2 * ss)
    for i, cx in enumerate((0.5, 0.32, 0.68)):
        r = (17 if i == 0 else 12) * ss
        d.polygon(star_points(int(w * cx), line_y + int(44 * ss), r),
                  fill=(255, 194, 51, 255), outline=(120, 74, 10, 255), width=ss)
    return canvas.convert('RGB').resize((164, 314), Image.LANCZOS)


def header_bmp(full, med):
    """Header 150x57: эмблема справа на чёрном, левый край растворяется
    в белый фон заголовка MUI — без тёмного прямоугольника-обрыва."""
    ss = 4
    w, h = 150 * ss, 57 * ss
    canvas = Image.new('RGBA', (w, h), (0, 0, 0, 255))
    emblem = med.resize((h, h), Image.LANCZOS)
    canvas.alpha_composite(emblem, (w - h - int(6 * ss), 0))
    # растворение левого края в белый
    fade_w = int(w * 0.34)
    white = Image.new('RGBA', (w, h), (255, 255, 255, 255))
    mask = Image.new('L', (w, 1), 255)
    for x in range(fade_w):
        mask.putpixel((x, 0), int(255 * x / fade_w))
    canvas = Image.composite(canvas, white, mask.resize((w, h)))
    return canvas.convert('RGB').resize((150, 57), Image.LANCZOS)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--master', default=os.path.join(ASSETS, 'icon.png'))
    args = ap.parse_args()
    src = Image.open(args.master).convert('RGBA')
    if src.size != (512, 512):
        src = src.resize((512, 512), Image.LANCZOS)
    master = Image.new('RGB', (512, 512), (0, 0, 0))
    master.paste(src, (0, 0), src)

    full = key_black(master)
    med = medallion(master)

    # порядок записи: сначала icon.png/logo.png, BMP последними (см. шапку)
    full.save(os.path.join(ASSETS, 'icon.png'))
    # logo.png — тот же арт, но оптимизированная копия и НЕ едет в asar
    # (build.files: !assets/logo.png); побайтовый дубль icon.png запрещён.
    full.save(os.path.join(ASSETS, 'logo.png'), optimize=True, compress_level=9)
    write_ico(os.path.join(ASSETS, 'icon.ico'),
              [render_icon(s, full, med) for s in ICO_SIZES])
    render_icon(32, full, med).save(os.path.join(ASSETS, 'tray-icon.png'))
    bg_path = os.path.join(ASSETS, 'offline', 'backgrounds', 'emblem_4k.jpg')
    welcome_bmp(full, bg_path).save(os.path.join(ASSETS, 'install-welcome.bmp'))
    header_bmp(full, med).save(os.path.join(ASSETS, 'install-header.bmp'))
    print('PI assets written to', os.path.normpath(ASSETS))
    return 0


if __name__ == '__main__':
    sys.exit(main())
