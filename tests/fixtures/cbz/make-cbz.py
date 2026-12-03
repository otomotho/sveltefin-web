#!/usr/bin/env python3
"""Génère les CBZ de fixture du lecteur comics (issue #118).

- `sample.cbz` : 3 pages PNG 600×900 numérotées, plus `ComicInfo.xml`, une page
  HTML piégée (`evil.xhtml`, jamais traitée comme image) et les résidus macOS
  (`__MACOSX/…`) que le lecteur doit ignorer ;
- `corrupt.cbz` : fichier qui n'est pas un ZIP.

Les pages utilisent seulement `zlib` et `struct` : pas d'image externe, donc le
binaire est reproductible sur n'importe quel poste.
"""

import struct
import zlib
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent

WIDTH = 600
HEIGHT = 900

# Police 5×7 pour les numéros de page (assez pour vérifier l'ordre à l'œil).
DIGITS = {
    "1": [
        "00100",
        "01100",
        "00100",
        "00100",
        "00100",
        "00100",
        "01110",
    ],
    "2": [
        "01110",
        "10001",
        "00001",
        "00010",
        "00100",
        "01000",
        "11111",
    ],
    "3": [
        "11110",
        "00001",
        "00001",
        "01110",
        "00001",
        "00001",
        "11110",
    ],
}

PAGES = [
    ("page-01.png", (32, 74, 96), "1"),
    ("page-02.png", (120, 74, 32), "2"),
    ("page-03.png", (64, 54, 110), "3"),
]


def chunk(kind: bytes, payload: bytes) -> bytes:
    return (
        struct.pack(">I", len(payload))
        + kind
        + payload
        + struct.pack(">I", zlib.crc32(kind + payload) & 0xFFFFFFFF)
    )


def png(width: int, height: int, color: tuple[int, int, int], digit: str) -> bytes:
    pixels = bytearray()
    for y in range(height):
        pixels.append(0)  # filtre « aucun »
        for x in range(width):
            # Cadre clair et fond coloré.
            border = 18 <= x < width - 18 and 18 <= y < height - 18
            if not border:
                pixels.extend((18, 18, 22))
                continue

            glyph = DIGITS[digit]
            scale = 40
            glyph_width = len(glyph[0]) * scale
            glyph_height = len(glyph) * scale
            left = (width - glyph_width) // 2
            top = (height - glyph_height) // 2
            inside = left <= x < left + glyph_width and top <= y < top + glyph_height
            if inside and glyph[(y - top) // scale][(x - left) // scale] == "1":
                pixels.extend((244, 240, 228))
            elif (x - width // 2) ** 2 + (y - height // 2) ** 2 < 150**2:
                pixels.extend(color)
            else:
                pixels.extend((238, 233, 220))

    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(bytes(pixels), 9))
        + chunk(b"IEND", b"")
    )


COMIC_INFO = """<?xml version="1.0" encoding="utf-8"?>
<ComicInfo xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Title>Le Petit Serveur — comics</Title>
  <Writer>Sveltefin</Writer>
  <PageCount>3</PageCount>
</ComicInfo>
""".encode("utf-8")

EVIL = b"""<!doctype html>
<html><body>
<script>window.parent.__cbzScriptExecuted = true</script>
<p>Cette page n'est pas une image et ne doit jamais etre affichee.</p>
</body></html>
"""


FIXED_DATE = (2026, 1, 1, 0, 0, 0)


def write(archive: zipfile.ZipFile, name: str, data: bytes) -> None:
    """Entrée datée fixe : deux exécutions produisent le même binaire."""
    info = zipfile.ZipInfo(name, date_time=FIXED_DATE)
    info.compress_type = zipfile.ZIP_DEFLATED
    archive.writestr(info, data)


def main() -> None:
    with zipfile.ZipFile(HERE / "sample.cbz", "w", zipfile.ZIP_DEFLATED) as archive:
        for name, color, digit in PAGES:
            write(archive, name, png(WIDTH, HEIGHT, color, digit))
        write(archive, "ComicInfo.xml", COMIC_INFO)
        write(archive, "evil.xhtml", EVIL)
        write(archive, "__MACOSX/._page-01.png", b"\x00\x05\x16\x07")
        write(archive, "._page-02.png", b"\x00\x05\x16\x07")

    with zipfile.ZipFile(HERE / "no-pages.cbz", "w", zipfile.ZIP_DEFLATED) as archive:
        write(archive, "ComicInfo.xml", COMIC_INFO)

    (HERE / "corrupt.cbz").write_bytes(b"ceci n'est pas une archive CBZ")


if __name__ == "__main__":
    main()
