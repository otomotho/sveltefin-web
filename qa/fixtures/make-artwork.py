#!/usr/bin/env python3
"""Génère les affiches des fixtures (PNG, sans dépendance) – qa/fixtures/artwork/.

Usage : python3 qa/fixtures/make-artwork.py  (depuis la racine du repo)
"""
import colorsys, hashlib, re, struct, unicodedata, zlib
from pathlib import Path

# 5x7 bitmap font (columns are 5-bit rows), enough for fixture titles.
F = {
 'A':[0b01110,0b10001,0b10001,0b11111,0b10001,0b10001,0b10001],
 'B':[0b11110,0b10001,0b10001,0b11110,0b10001,0b10001,0b11110],
 'C':[0b01110,0b10001,0b10000,0b10000,0b10000,0b10001,0b01110],
 'D':[0b11110,0b10001,0b10001,0b10001,0b10001,0b10001,0b11110],
 'E':[0b11111,0b10000,0b10000,0b11110,0b10000,0b10000,0b11111],
 'F':[0b11111,0b10000,0b10000,0b11110,0b10000,0b10000,0b10000],
 'G':[0b01110,0b10001,0b10000,0b10111,0b10001,0b10001,0b01111],
 'H':[0b10001,0b10001,0b10001,0b11111,0b10001,0b10001,0b10001],
 'I':[0b11111,0b00100,0b00100,0b00100,0b00100,0b00100,0b11111],
 'J':[0b00111,0b00010,0b00010,0b00010,0b00010,0b10010,0b01100],
 'K':[0b10001,0b10010,0b10100,0b11000,0b10100,0b10010,0b10001],
 'L':[0b10000,0b10000,0b10000,0b10000,0b10000,0b10000,0b11111],
 'M':[0b10001,0b11011,0b10101,0b10101,0b10001,0b10001,0b10001],
 'N':[0b10001,0b11001,0b10101,0b10011,0b10001,0b10001,0b10001],
 'O':[0b01110,0b10001,0b10001,0b10001,0b10001,0b10001,0b01110],
 'P':[0b11110,0b10001,0b10001,0b11110,0b10000,0b10000,0b10000],
 'Q':[0b01110,0b10001,0b10001,0b10001,0b10101,0b10010,0b01101],
 'R':[0b11110,0b10001,0b10001,0b11110,0b10100,0b10010,0b10001],
 'S':[0b01111,0b10000,0b10000,0b01110,0b00001,0b00001,0b11110],
 'T':[0b11111,0b00100,0b00100,0b00100,0b00100,0b00100,0b00100],
 'U':[0b10001,0b10001,0b10001,0b10001,0b10001,0b10001,0b01110],
 'V':[0b10001,0b10001,0b10001,0b10001,0b10001,0b01010,0b00100],
 'W':[0b10001,0b10001,0b10001,0b10101,0b10101,0b10101,0b01010],
 'X':[0b10001,0b10001,0b01010,0b00100,0b01010,0b10001,0b10001],
 'Y':[0b10001,0b10001,0b01010,0b00100,0b00100,0b00100,0b00100],
 'Z':[0b11111,0b00001,0b00010,0b00100,0b01000,0b10000,0b11111],
 '0':[0b01110,0b10001,0b10011,0b10101,0b11001,0b10001,0b01110],
 '1':[0b00100,0b01100,0b00100,0b00100,0b00100,0b00100,0b01110],
 '2':[0b01110,0b10001,0b00001,0b00010,0b00100,0b01000,0b11111],
 '3':[0b11110,0b00001,0b00001,0b01110,0b00001,0b00001,0b11110],
 '4':[0b00010,0b00110,0b01010,0b10010,0b11111,0b00010,0b00010],
 '5':[0b11111,0b10000,0b11110,0b00001,0b00001,0b10001,0b01110],
 '6':[0b00110,0b01000,0b10000,0b11110,0b10001,0b10001,0b01110],
 '7':[0b11111,0b00001,0b00010,0b00100,0b01000,0b01000,0b01000],
 '8':[0b01110,0b10001,0b10001,0b01110,0b10001,0b10001,0b01110],
 '9':[0b01110,0b10001,0b10001,0b01111,0b00001,0b00010,0b01100],
 ' ':[0,0,0,0,0,0,0],
 '-':[0,0,0,0b11111,0,0,0],
 ':':[0,0b00100,0b00100,0,0b00100,0b00100,0],
 '.':[0,0,0,0,0,0b00110,0b00110],
 "'":[0b00100,0b00100,0,0,0,0,0],
 '!':[0b00100,0b00100,0b00100,0b00100,0b00100,0,0b00100],
 '?':[0b01110,0b10001,0b00001,0b00010,0b00100,0,0b00100],
}

def write_png(path, width, height, rows):
    raw = b''.join(b'\x00' + bytes(row) for row in rows)
    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag+data) & 0xffffffff)
    ihdr = struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    Path(path).write_bytes(png)

def lerp(a,b,t): return int(a+(b-a)*t)

def slugify(title):
    plain = unicodedata.normalize('NFKD', title).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', '-', plain.lower()).strip('-')

def colors_for(title):
    """Teinte déterministe par titre : chaque item obtient sa propre affiche."""
    digest = hashlib.sha256(title.encode('utf-8')).digest()
    hue = int.from_bytes(digest[:2], 'big') % 360
    accent_hue = (hue + 180) % 360
    c0 = tuple(int(v*255) for v in colorsys.hsv_to_rgb(hue/360, 0.68, 0.18))
    c1 = tuple(int(v*255) for v in colorsys.hsv_to_rgb(((hue+32)%360)/360, 0.58, 0.68))
    accent = tuple(int(v*255) for v in colorsys.hsv_to_rgb(accent_hue/360, 0.62, 1.0))
    return c0, c1, accent

def draw_text(rows, text, scale, color, width, height, top):
    text = text.upper()
    glyph_w = 6*scale
    total = len(text)*glyph_w - scale
    x0 = max(scale*2, (width-total)//2)
    y0 = top
    for ci,ch in enumerate(text):
        g = F.get(ch, F[' '])
        for gy in range(7):
            for gx in range(5):
                if g[gy] & (1 << (4-gx)):
                    for dy in range(scale):
                        for dx in range(scale):
                            x = x0 + ci*glyph_w + gx*scale + dx
                            y = y0 + gy*scale + dy
                            if 0 <= x < width and 0 <= y < height:
                                rows[y][x*3:x*3+3] = bytes(color)

def poster(path, w, h, title):
    c0, c1, accent = colors_for(title)
    rows = []
    for y in range(h):
        t = y/(h-1)
        base = (lerp(c0[0],c1[0],t), lerp(c0[1],c1[1],t), lerp(c0[2],c1[2],t))
        row = bytearray()
        for x in range(w):
            # soft diagonal accent band
            band = ((x*0.7 + y*0.3) % (w*0.9)) < w*0.12
            c = tuple(min(255, int(v*0.55 + a*0.45)) for v,a in zip(base, accent)) if band else base
            row += bytes(c)
        rows.append(row)
    scale = max(3, min(10, w//60))
    # wrap title on spaces into up to 3 lines
    words = title.upper().split()
    lines, cur = [], ''
    max_chars = max(8, w//(6*scale) - 1)
    for word in words:
        if len(cur)+len(word)+1 > max_chars and cur:
            lines.append(cur); cur = word
        else:
            cur = (cur+' '+word).strip()
    if cur: lines.append(cur)
    line_h = 9*scale
    total_h = len(lines)*line_h
    top = max(scale*4, (h-total_h)//2 - scale*10)
    for i,line in enumerate(lines):
        # shadow then foreground
        draw_text(rows, line, scale, (0,0,0), w, h, top+i*line_h+scale)
        draw_text(rows, line, scale, (255,255,255), w, h, top+i*line_h)
    write_png(path, w, h, rows)

QA = Path('qa/fixtures/artwork/qa')
E2E = Path('qa/fixtures/artwork/e2e')
GRID = E2E/'grid'
GRID.mkdir(parents=True, exist_ok=True)

# Une affiche par item : le titre pilote la teinte, le nom de fichier suit l'item.
specs = [
 (QA,400,600,'Aurora Drift'),
 (QA,400,600,'Harbor Lights'),
 (QA,400,600,'Signal Lost'),
 (QA,600,600,'Open Water'),
 (QA,400,600,'The Little Server That Could'),
 (QA,800,500,'Harbor Sunset'),
 (E2E,400,600,'Dune Part Two'),
 (E2E,400,600,'The Matrix'),
 (E2E,400,600,'Severance'),
 (E2E,600,600,'Random Access Memories'),
]

# Affiches de la grille e2e : un fichier par item paginé, nommé par son Id.
for directory, width, height, title in specs:
    poster(directory/f'{slugify(title)}.png', width, height, title)

for route, count, label in (
    ('movies', 250, 'Film'),
    ('mixed', 150, 'Mixte'),
    ('homevideos', 120, 'Video'),
):
    for index in range(count):
        poster(GRID/f'{route}-{index:03d}.png', 240, 360, f'{label} {index}')
print(f'{len(specs) + 520} affiches générées')
