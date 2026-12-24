#!/usr/bin/env python3
"""Rasterise draw ops recorded by render-shots.mjs (the game's own draw code) to a JPEG.
Usage: render-shots.py ops.json out.jpg"""
import json, math, re, sys
from PIL import Image, ImageDraw, ImageFont

SS = 2  # supersample
W, H = 1280, 720
SERIF = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
SERIF_B = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
_fonts = {}

def font(size, bold):
    key = (round(size * SS), bold)
    if key not in _fonts:
        _fonts[key] = ImageFont.truetype(SERIF_B if bold else SERIF, max(8, round(size * SS)))
    return _fonts[key]

def parse_color(c):
    if c.startswith('#'):
        h = c[1:]
        if len(h) == 3: h = ''.join(ch * 2 for ch in h)
        return tuple(int(h[i:i+2], 16) for i in (0, 2, 4)) + (255,)
    m = re.match(r'rgba?\(([^)]+)\)', c)
    if m:
        parts = [float(p) for p in m.group(1).split(',')]
        a = int(parts[3] * 255) if len(parts) > 3 else 255
        return (int(parts[0]), int(parts[1]), int(parts[2]), a)
    return (0, 0, 0, 255)

def lerp_color(stops, t):
    stops = sorted(stops)
    if t <= stops[0][0]: return parse_color(stops[0][1])
    if t >= stops[-1][0]: return parse_color(stops[-1][1])
    for (o0, c0), (o1, c1) in zip(stops, stops[1:]):
        if o0 <= t <= o1:
            f = 0 if o1 == o0 else (t - o0) / (o1 - o0)
            a, b = parse_color(c0), parse_color(c1)
            return tuple(round(a[i] + (b[i] - a[i]) * f) for i in range(4))
    return parse_color(stops[-1][1])

def gradient_image(style, bbox=(0, 0, W, H)):
    """Gradient over bbox at low res, upscaled (smooth enough for washes/tints)."""
    bx0, by0, bx1, by1 = bbox
    gw, gh = max(8, int((bx1-bx0)/4)), max(8, int((by1-by0)/4))
    img = Image.new('RGBA', (gw, gh))
    px = img.load()
    sx, sy = (bx1-bx0) / gw, (by1-by0) / gh
    if style['grad'] == 'linear':
        x0, y0 = style['from']; x1, y1 = style['to']
        dx, dy = x1 - x0, y1 - y0
        denom = dx * dx + dy * dy or 1
        for j in range(gh):
            for i in range(gw):
                t = ((bx0 + i * sx - x0) * dx + (by0 + j * sy - y0) * dy) / denom
                px[i, j] = lerp_color(style['stops'], max(0, min(1, t)))
    else:
        cx, cy = style['to']; r0, r1 = style['r0'], max(style['r1'], 1)
        for j in range(gh):
            for i in range(gw):
                d = math.hypot(bx0 + i * sx - cx, by0 + j * sy - cy)
                t = max(0, min(1, (d - r0) / max(1, r1 - r0)))
                px[i, j] = lerp_color(style['stops'], t)
    return img.resize((max(1,int((bx1-bx0)*SS)), max(1,int((by1-by0)*SS))), Image.BILINEAR)

def scaled(path):
    return [[(x * SS, y * SS) for x, y in sub] for sub in path if len(sub) >= 2]

def path_mask(path):
    mask = Image.new('L', (W * SS, H * SS), 0)
    d = ImageDraw.Draw(mask)
    for sub in scaled(path):
        if len(sub) >= 3:
            d.polygon(sub, fill=255)
    return mask

def dash_segments(sub, dash, offset):
    if not dash or sum(dash) <= 0:
        return [sub]
    segs, cur, di, remain = [], [], 0, dash[0]
    # apply offset
    off = offset % sum(dash)
    while off > 0:
        take = min(off, remain)
        remain -= take; off -= take
        if remain <= 0:
            di = (di + 1) % len(dash); remain = dash[di]
    drawing = di % 2 == 0
    for (x0, y0), (x1, y1) in zip(sub, sub[1:]):
        seg_len = math.hypot(x1 - x0, y1 - y0)
        cx, cy, left = x0, y0, seg_len
        if drawing and not cur:
            cur = [(cx, cy)]
        while left > 0:
            step = min(left, remain)
            f = step / seg_len if seg_len else 0
            nx, ny = cx + (x1 - x0) * (step / seg_len if seg_len else 0), cy + (y1 - y0) * (step / seg_len if seg_len else 0)
            # recompute properly from segment param
            consumed = seg_len - left + step
            nx, ny = x0 + (x1 - x0) * consumed / seg_len, y0 + (y1 - y0) * consumed / seg_len
            if drawing:
                cur.append((nx, ny))
            cx, cy, left, remain = nx, ny, left - step, remain - step
            if remain <= 0.001:
                if drawing and len(cur) >= 2:
                    segs.append(cur)
                cur = []
                di = (di + 1) % len(dash); remain = dash[di]; drawing = di % 2 == 0
                if drawing:
                    cur = [(cx, cy)]
        if drawing and cur and cur[-1] != (x1, y1):
            cur.append((x1, y1))
    if drawing and len(cur) >= 2:
        segs.append(cur)
    return segs

def main():
    ops = json.load(open(sys.argv[1]))
    base = Image.new('RGBA', (W * SS, H * SS), (20, 32, 46, 255))
    clip_stack = [None]  # None = no clip, else L mask

    def composite(layer, dest=(0, 0)):
        clip = clip_stack[-1]
        if clip is not None:
            clip_c = clip.crop((dest[0], dest[1], dest[0] + layer.width, dest[1] + layer.height))
            a = layer.split()[3]
            layer.putalpha(Image.composite(a, Image.new('L', a.size, 0), clip_c))
        base.alpha_composite(layer, dest)

    def bbox_of(path, pad=4):
        pts = [p for sub in path for p in sub]
        if not pts: return None
        x0 = max(0, int(min(p[0] for p in pts)) - pad); y0 = max(0, int(min(p[1] for p in pts)) - pad)
        x1 = min(W, int(max(p[0] for p in pts)) + pad + 1); y1 = min(H, int(max(p[1] for p in pts)) + pad + 1)
        if x1 <= x0 or y1 <= y0: return None
        return (x0, y0, x1, y1)

    def shifted(path, bbox):
        return [[((x - bbox[0]) * SS, (y - bbox[1]) * SS) for x, y in sub] for sub in path if len(sub) >= 2]

    for op in ops:
        kind = op['op']
        if kind == 'save':
            clip_stack.append(clip_stack[-1])
        elif kind == 'restore':
            if len(clip_stack) > 1: clip_stack.pop()
        elif kind == 'clip':
            mask = path_mask(op['path'])
            prev = clip_stack[-1]
            if prev is not None:
                mask = Image.composite(mask, Image.new('L', mask.size, 0), prev)
            clip_stack[-1] = mask
        elif kind == 'fill':
            style = op['style']
            bbox = bbox_of(op['path'])
            if bbox is None: continue
            size = ((bbox[2]-bbox[0]) * SS, (bbox[3]-bbox[1]) * SS)
            if 'grad' in style:
                layer = gradient_image(style, bbox)
                mask = Image.new('L', size, 0)
                md = ImageDraw.Draw(mask)
                for sub in shifted(op['path'], bbox):
                    if len(sub) >= 3: md.polygon(sub, fill=255)
                a = layer.split()[3].point(lambda v: int(v * op['alpha']))
                layer.putalpha(Image.composite(a, Image.new('L', a.size, 0), mask))
                composite(layer, (bbox[0] * SS, bbox[1] * SS))
            else:
                col = parse_color(style['color'])
                col = col[:3] + (int(col[3] * op['alpha']),)
                layer = Image.new('RGBA', size, (0, 0, 0, 0))
                d = ImageDraw.Draw(layer)
                for sub in shifted(op['path'], bbox):
                    if len(sub) >= 3:
                        d.polygon(sub, fill=col)
                composite(layer, (bbox[0] * SS, bbox[1] * SS))
        elif kind == 'stroke':
            style = op['style']
            col = parse_color(style['color']) if 'color' in style else lerp_color(style['stops'], 0.5)
            col = col[:3] + (int(col[3] * op['alpha']),)
            bbox = bbox_of(op['path'], pad=int(op['lw']) + 4)
            if bbox is None: continue
            layer = Image.new('RGBA', ((bbox[2]-bbox[0]) * SS, (bbox[3]-bbox[1]) * SS), (0, 0, 0, 0))
            d = ImageDraw.Draw(layer)
            lw = max(1, round(op['lw'] * SS))
            for sub in shifted(op['path'], bbox):
                for seg in dash_segments(sub, [x * SS for x in op['dash']], op['dashOff'] * SS):
                    if len(seg) >= 2:
                        d.line(seg, fill=col, width=lw, joint='curve')
                        r = lw / 2
                        for (x, y) in (seg[0], seg[-1]):
                            d.ellipse([x - r, y - r, x + r, y + r], fill=col)
            composite(layer, (bbox[0] * SS, bbox[1] * SS))
        elif kind == 'text':
            style = op['style']
            col = parse_color(style['color']) if 'color' in style else (255, 255, 255, 255)
            col = col[:3] + (int(col[3] * op['alpha']),)
            f = font(op['size'], op['bold'])
            tw = ImageDraw.Draw(base).textlength(op['text'], font=f)
            cx, cy = op['at'][0] * SS, op['at'][1] * SS
            x0 = int(cx - tw / 2 - 8) if op['align'] == 'center' else int(cx - tw - 8) if op['align'] == 'right' else int(cx - 8)
            y0 = int(cy - op['size'] * SS)
            x0c, y0c = max(0, x0), max(0, y0)
            layer = Image.new('RGBA', (int(tw) + 16, int(op['size'] * SS * 2) + 8), (0, 0, 0, 0))
            d = ImageDraw.Draw(layer)
            anchor = {'left': 'lm', 'center': 'mm', 'right': 'rm'}.get(op['align'], 'lm')
            d.text((cx - x0c, cy - y0c), op['text'], font=f, fill=col, anchor=anchor)
            composite(layer, (x0c, y0c))

    out = base.convert('RGB').resize((W, H), Image.LANCZOS)
    out.save(sys.argv[2], quality=84)
    print(sys.argv[2], 'written')

if __name__ == '__main__':
    main()
