# Íconos de Tesela para instalarla como app: python3 tools/make_icons.py
from PIL import Image, ImageDraw
import os
BRAND = (86, 87, 126, 255)
def icon(size, maskable=False, path=None):
    im = Image.new('RGBA', (size, size), BRAND if maskable else (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if not maskable:
        d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * 0.22), fill=BRAND)
    pad = size * (0.27 if maskable else 0.2)
    cell = (size - 2 * pad) * 12 / 26
    gap = (size - 2 * pad) * 2 / 26
    alphas = [1.0, .55, .75, .35]
    for i, a in enumerate(alphas):
        x = pad + (i % 2) * (cell + gap); y = pad + (i // 2) * (cell + gap)
        layer = Image.new('RGBA', (size, size), (0, 0, 0, 0))
        ImageDraw.Draw(layer).rounded_rectangle([x, y, x + cell, y + cell], radius=cell * 0.21, fill=(255, 255, 255, int(255 * a)))
        im = Image.alpha_composite(im, layer)
    im.save(path)
out = os.path.join(os.path.dirname(__file__), '..', 'icons')
icon(192, path=os.path.join(out, 'icon-192.png'))
icon(512, path=os.path.join(out, 'icon-512.png'))
icon(512, maskable=True, path=os.path.join(out, 'icon-maskable-512.png'))
print('ok')
