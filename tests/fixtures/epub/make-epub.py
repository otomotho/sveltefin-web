#!/usr/bin/env python3
"""Génère l'EPUB de fixture du lecteur de livres (issue #24).

Le fichier produit est commité : les tests ne dépendent pas de Python. Le script
reste la source reproductible du binaire.

Contenu volontairement hostile dans le chapitre 2 (`<script>`, gestionnaire
d'événement inline, sortie CSS par chevauchement, `template`, SMIL,
`foreignObject`, `annotation-xml`) : il prouve que le lecteur rend le contenu
sans exécuter de script et sans laisser le livre accéder au DOM de l'application.
"""

from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

HERE = Path(__file__).resolve().parent
OUTPUT = HERE / "sample.epub"

TITLE = "Le Petit Serveur"
IDENTIFIER = "urn:uuid:6f1d2c3a-24b0-4b8f-9f60-5f6e7d8c9b0a"
CSS_BREAKOUT = "<</st</styleyle/style><scr<scriptipt>alert(1)</script>"

CHAPTERS = [
    (
        "chapter1.xhtml",
        "Chapitre 1 — Le cluster",
        [
            "Le petit serveur habitait une machine grise, posée dans un recoin de la cave. "
            "Chaque matin, il comptait ses nœuds comme d'autres comptent les moutons : un, deux, trois.",
            "Le premier nœud s'appelait Guinness. Il portait les données avec sérieux, et quand on lui "
            "demandait combien de copies il gardait, il répondait toujours « deux, sur deux nœuds distincts ».",
            "Le deuxième nœud s'appelait Dungarvan. Il lui arrivait de s'endormir au mauvais moment, "
            "mais il se réveillait toujours avec le sentiment d'avoir beaucoup rêvé.",
            "Le troisième nœud s'appelait Kinnegar. Il aimait les livres, les longs chapitres, et les "
            "histoires qui prennent leur temps avant de révéler leur fin.",
            "Ils formaient un trio improbable, relié par des câbles courts et un réseau de pods au MTU "
            "raisonnable. Ensemble, ils faisaient tourner une bibliothèque entière.",
        ],
    ),
    (
        "chapter2.xhtml",
        "Chapitre 2 — La bibliothèque",
        [
            "La bibliothèque du petit serveur contenait des films, des séries, de la musique et des "
            "livres. Les livres étaient les plus discrets : ils ne faisaient pas de bruit, ne demandaient "
            "pas de transcodage, et se contentaient d'attendre qu'un lecteur veuille bien les ouvrir.",
            "Un jour, un EPUB arriva dans le dossier des livres. Il était petit, mais il contenait des "
            "chapitres, une table des matières et même un chapitre qui prétendait exécuter du code.",
            "« Méfie-toi », dit Guinness. « Un livre n'est pas une application. On l'ouvre, on lit, "
            "et on le referme. »",
            "Le petit serveur ouvrit donc le livre dans une pièce séparée, une iframe sans scripts. "
            "Les mots s'affichèrent, les images aussi, mais aucune ligne de code ne s'exécuta.",
            "<script>window.parent.__epubScriptExecuted = true; document.title = 'PWNED';</script>",
            "<img src=\"missing.png\" alt=\"\" onerror=\"window.parent.__epubInlineHandler = true\">",
            "<a href=\"javascript:window.parent.__epubLinkExecuted = true\">Un lien qui ne doit rien faire</a>",
            f"<style>{CSS_BREAKOUT}</style>",
            "<template><p>template-marker</p><script>window.parent.__epubTemplateExecuted = true;</script></template>",
            "<svg xmlns=\"http://www.w3.org/2000/svg\"><circle r=\"1\">"
            "<animate attributeName=\"r\" values=\"1;9\" dur=\"1s\"/>"
            "<animateTransform attributeName=\"transform\" type=\"rotate\" values=\"0;360\"/>"
            "<animateMotion path=\"M0 0\"/>"
            "<set attributeName=\"r\" to=\"9\"/>"
            "<mpath href=\"#path\"/>"
            "</circle><foreignObject><p>foreign-object-marker</p></foreignObject></svg>",
            "<math xmlns=\"http://www.w3.org/1998/Math/MathML\">"
            "<annotation-xml encoding=\"text/html\"><p>annotation-marker</p></annotation-xml></math>",
            "Le chapitre continua tranquillement. Les paragraphes s'enchaînaient, la page se Tournait, "
            "et le lecteur gardait sa position pour la prochaine visite.",
            "« Tu vois », dit Kinnegar, « on peut lire sans se faire mordre. »",
        ],
    ),
    (
        "chapter3.xhtml",
        "Chapitre 3 — La reprise",
        [
            "Le lendemain, le lecteur revint. Il rouvrit le même livre et retrouva exactement le "
            "paragraphe où il s'était arrêté. La position avait été gardée, non pas dans le serveur, "
            "mais dans un tiroir local, à côté du lit.",
            "Le petit serveur sourit. Il aimait les histoires qui finissent bien, surtout quand elles "
            "finissent au même endroit que la veille.",
            "Puis il retourna compter ses nœuds. Un, deux, trois. Et la bibliothèque resta ouverte.",
        ],
    ),
]

STYLE = """
body {
  margin: 0;
  padding: 0;
  font-family: Georgia, 'Times New Roman', serif;
  line-height: 1.5;
}
h1 { font-size: 1.6em; line-height: 1.2; margin: 0 0 1em; }
p { margin: 0 0 1em; }
/* CSS_BREAKOUT_PLACEHOLDER */
""".replace("CSS_BREAKOUT_PLACEHOLDER", CSS_BREAKOUT)


def chapter_document(title: str, paragraphs: list[str]) -> str:
    body = "\n".join(f"<p>{paragraph}</p>" for paragraph in paragraphs)
    return f"""<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="fr">
<head><meta charset="utf-8"><title>{title}</title><link rel="stylesheet" type="text/css" href="style.css"></head>
<body><h1>{title}</h1>
{body}
</body>
</html>
"""


def nav_document() -> str:
    items = "\n".join(
        f'      <li><a href="{href}">{title}</a></li>' for href, title, _ in CHAPTERS
    )
    return f"""<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="fr">
<head><meta charset="utf-8"><title>Table des matières</title></head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>Table des matières</h1>
    <ol>
{items}
    </ol>
  </nav>
</body>
</html>
"""


def ncx_document() -> str:
    points = "\n".join(
        f"""    <navPoint id="nav-{index}" playOrder="{index}">
      <navLabel><text>{title}</text></navLabel>
      <content src="{href}"/>
    </navPoint>"""
        for index, (href, title, _) in enumerate(CHAPTERS, start=1)
    )
    return f"""<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="fr">
  <head><meta name="dtb:uid" content="{IDENTIFIER}"/></head>
  <docTitle><text>{TITLE}</text></docTitle>
  <navMap>
{points}
  </navMap>
</ncx>
"""


def opf_document() -> str:
    manifest = "\n".join(
        f'    <item id="{Path(href).stem}" href="{href}" media-type="application/xhtml+xml"/>'
        for href, _, _ in CHAPTERS
    )
    spine = "\n".join(
        f'    <itemref idref="{Path(href).stem}"/>' for href, _, _ in CHAPTERS
    )
    return f"""<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="fr">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">{IDENTIFIER}</dc:identifier>
    <dc:title>{TITLE}</dc:title>
    <dc:language>fr</dc:language>
    <dc:creator>Sveltefin</dc:creator>
    <meta property="dcterms:modified">2026-12-02T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="style" href="style.css" media-type="text/css"/>
{manifest}
  </manifest>
  <spine toc="ncx">
{spine}
  </spine>
</package>
"""


def container_document() -> str:
    return """<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
"""


def write_entry(archive: ZipFile, name: str, data: str) -> None:
    archive.writestr(name, data.encode("utf-8"), compress_type=ZIP_DEFLATED)


def main() -> None:
    with ZipFile(OUTPUT, "w") as archive:
        mimetype = ZipInfo("mimetype")
        mimetype.compress_type = ZIP_STORED
        archive.writestr(mimetype, b"application/epub+zip")

        write_entry(archive, "META-INF/container.xml", container_document())
        write_entry(archive, "OEBPS/content.opf", opf_document())
        write_entry(archive, "OEBPS/nav.xhtml", nav_document())
        write_entry(archive, "OEBPS/toc.ncx", ncx_document())
        write_entry(archive, "OEBPS/style.css", STYLE)
        for href, title, paragraphs in CHAPTERS:
            write_entry(archive, f"OEBPS/{href}", chapter_document(title, paragraphs))

    print(f"{OUTPUT} ({OUTPUT.stat().st_size} octets)")


if __name__ == "__main__":
    main()
