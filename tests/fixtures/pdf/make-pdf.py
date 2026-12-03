#!/usr/bin/env python3
"""Génère les PDF de fixture du lecteur paginé (issue #118).

Trois fichiers commités, produits sans dépendance :

- `sample.pdf` : 3 pages A4 portrait, fond coloré et numéro de page dessiné en
  rectangles (aucune police, donc aucun `standard_fonts` requis pour la fixture) ;
- `trapped.pdf` : 2 pages + `/OpenAction` JavaScript et une action `/Launch`
  supplémentaires ; pdf.js n'exécute rien, le test le vérifie ;
- `corrupt.pdf` : en-tête PDF valide mais corps illisible.

Le script reste la source reproductible des binaires. Aucun outil externe n'est
requis : les objects, la table xref et les offsets sont calculés ici.
"""

from pathlib import Path

HERE = Path(__file__).resolve().parent

WIDTH = 612
HEIGHT = 792

PAGES = [
    ((0.93, 0.90, 0.82), (0.20, 0.30, 0.45)),
    ((0.84, 0.90, 0.93), (0.16, 0.42, 0.38)),
    ((0.90, 0.84, 0.93), (0.42, 0.22, 0.48)),
]

# Segments d'un afficheur 7 segments : (x, y, largeur, hauteur) en unités du
# chiffre, origine en bas à gauche.
SEGMENTS = {
    "a": (1, 6, 5, 1),
    "b": (6, 3.5, 1, 2.5),
    "c": (6, 0, 1, 2.5),
    "d": (1, 0, 5, 1),
    "e": (0, 0, 1, 2.5),
    "f": (0, 3.5, 1, 2.5),
    "g": (1, 2.75, 5, 1),
}

DIGITS = {
    1: "bc",
    2: "abged",
    3: "abgcd",
}


def digit_rects(x: float, y: float, scale: float, digit: int) -> list[tuple[float, float, float, float]]:
    return [
        (x + sx * scale, y + sy * scale, sw * scale, sh * scale)
        for segment in DIGITS[digit]
        for sx, sy, sw, sh in [SEGMENTS[segment]]
    ]


def content_stream(background: tuple[float, float, float], ink: tuple[float, float, float], number: int) -> bytes:
    r, g, b = background
    ir, ig, ib = ink
    parts = [
        "q",
        f"{r} {g} {b} rg",
        f"0 0 {WIDTH} {HEIGHT} re f",
        "0.15 0.15 0.18 RG 3 w",
        f"24 24 {WIDTH - 48} {HEIGHT - 48} re S",
        "Q",
        f"{ir} {ig} {ib} rg",
    ]
    for x, y, width, height in digit_rects((WIDTH - 240) / 2, (HEIGHT - 208) / 2, 32, number):
        parts.append(f"{x:.2f} {y:.2f} {width:.2f} {height:.2f} re f")

    # Texte en Helvetica : force pdf.js à charger une police standard
    # (`standard_fonts/LiberationSans-Regular.ttf`) et à exercer notre factory.
    parts.extend(
        [
            "BT",
            "/F1 34 Tf",
            "0.12 0.15 0.20 rg",
            f"180 180 Td",
            f"(PDF page {number}) Tj",
            "ET",
        ]
    )
    return ("\n".join(parts) + "\n").encode("latin-1")


def build_pdf(pages: list[tuple[tuple[float, float, float], tuple[float, float, float]]], trap: bool) -> bytes:
    objects: list[bytes] = []

    # 1 = catalogue, 2 = arbre de pages, puis une paire page/contenu par page,
    # la police standard, et enfin l'action piégée quand elle existe.
    font_number = 3 + 2 * len(pages)
    action_number = font_number + 1

    catalog = "<< /Type /Catalog /Pages 2 0 R"
    if trap:
        catalog += f" /OpenAction {action_number} 0 R /AA << /WC {action_number} 0 R >>"
    catalog += " >>"
    objects.append(catalog.encode("latin-1"))

    kids = " ".join(f"{3 + 2 * index} 0 R" for index in range(len(pages)))
    objects.append(f"<< /Type /Pages /Kids [{kids}] /Count {len(pages)} >>".encode("latin-1"))

    for index, (background, ink) in enumerate(pages):
        page_number = 3 + 2 * index
        content_number = page_number + 1
        objects.append(
            (
                f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {WIDTH} {HEIGHT}] "
                f"/Resources << /Font << /F1 {font_number} 0 R >> >> "
                f"/Contents {content_number} 0 R >>"
            ).encode("latin-1")
        )
        stream = content_stream(background, ink, index + 1)
        objects.append(
            b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"endstream"
        )

    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")

    if trap:
        objects.append(
            b"<< /Type /Action /S /JavaScript "
            b"/JS (window.parent.__pdfScriptExecuted = true) >>"
        )

    output = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = [0]
    for number, body in enumerate(objects, start=1):
        offsets.append(len(output))
        output += f"{number} 0 obj\n".encode("latin-1") + body + b"\nendobj\n"

    xref_offset = len(output)
    output += f"xref\n0 {len(objects) + 1}\n".encode("latin-1")
    output += b"0000000000 65535 f \n"
    for offset in offsets[1:]:
        output += f"{offset:010d} 00000 n \n".encode("latin-1")
    output += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
        f"startxref\n{xref_offset}\n%%EOF\n"
    ).encode("latin-1")
    return bytes(output)


def main() -> None:
    (HERE / "sample.pdf").write_bytes(build_pdf(PAGES, trap=False))
    (HERE / "trapped.pdf").write_bytes(build_pdf(PAGES[:2], trap=True))
    (HERE / "corrupt.pdf").write_bytes(b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog\n%%EOF\n")


if __name__ == "__main__":
    main()
