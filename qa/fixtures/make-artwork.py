#!/usr/bin/env python3
"""Génère les affiches des fixtures (PNG, sans dépendance) – qa/fixtures/artwork/.

Usage : python3 qa/fixtures/make-artwork.py  (depuis la racine du repo)
"""
import struct, zlib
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

def poster(path, w, h, title, c0, c1, accent):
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
specs = [
 (QA/'aurora-drift.png', 400,600,'Aurora Drift',(9,26,58),(108,186,255),(255,170,90)),
 (QA/'harbor-lights.png',400,600,'Harbor Lights',(6,32,36),(32,148,140),(255,214,120)),
 (QA/'signal-lost.png',400,600,'Signal Lost',(18,10,32),(132,74,190),(90,220,255)),
 (QA/'open-water.png',600,600,'Open Water',(2,36,58),(20,120,180),(240,240,255)),
 (QA/'the-little-server.png',400,600,'The Little Server',(40,26,10),(170,120,40),(255,235,170)),
 (QA/'harbor-sunset.png',800,500,'Harbor Sunset',(11,29,51),(224,122,63),(255,242,208)),
 (E2E/'dune-part-two.png',400,600,'Dune Part Two',(46,26,8),(196,120,40),(255,225,170)),
 (E2E/'the-matrix.png',400,600,'The Matrix',(2,28,18),(10,120,70),(180,255,210)),
 (E2E/'severance.png',400,600,'Severance',(30,4,22),(150,20,70),(255,210,235)),
 (E2E/'random-access-memories.png',600,600,'Random Access Memories',(26,26,26),(180,180,180),(255,214,90)),
]
for item in specs:
    poster(*item)
    print(item[0], item[0].stat().st_size)
