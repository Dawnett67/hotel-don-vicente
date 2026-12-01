"""Genera el logo del Hotel Don Vicente como SVG vectorial.

Uso:  python3 scripts/logo/generar_logo.py
Requiere: fonttools, brotli, uharfbuzz  (pip install fonttools brotli uharfbuzz)

Salida en src/assets/logo/:
  logo.svg              emblema + "Don Vicente" + "HOTEL" (vertical, bordó)
  logo-negro.svg        igual, en negro, para la impresora térmica
  logo-horizontal.svg   emblema a la izquierda y texto a la derecha
  emblema.svg           solo corona y monograma
El texto se convierte a trazados, así el logo no depende de fuentes instaladas.
"""
import math
import os

import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

AQUI = os.path.dirname(os.path.abspath(__file__))
SALIDA = os.path.join(AQUI, "..", "..", "src", "assets", "logo")
FUENTE = os.path.join(AQUI, "tinos-latin-700-normal.woff2")
BORDO = "#7A1E2C"


def n(v):
    return f"{v:.2f}".rstrip("0").rstrip(".")


# ---------------------------------------------------------------- texto
_tt = TTFont(FUENTE)
_glyphs = _tt.getGlyphSet()
_upm = _tt["head"].unitsPerEm
_tt.flavor = None
_tmp = os.path.join(AQUI, ".tinos-tmp.ttf")
_tt.save(_tmp)
with open(_tmp, "rb") as fh:
    _hbfont = hb.Font(hb.Face(fh.read()))
os.remove(_tmp)


def texto(cadena, tam, x_centro, y_base, espaciado=0.0):
    """Devuelve (d, ancho) con el texto centrado en x_centro y apoyado en y_base."""
    buf = hb.Buffer()
    buf.add_str(cadena)
    buf.guess_segment_properties()
    hb.shape(_hbfont, buf, {"kern": True, "liga": False})
    esc = tam / _upm
    extra = espaciado * tam
    cantidad = len(buf.glyph_infos)
    ancho = sum(p.x_advance for p in buf.glyph_positions) * esc + extra * (cantidad - 1)
    x = x_centro - ancho / 2
    partes = []
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        nombre = _tt.getGlyphName(info.codepoint)
        pen = SVGPathPen(_glyphs, ntos=n)
        t = TransformPen(pen, (esc, 0, 0, -esc, x + pos.x_offset * esc, y_base - pos.y_offset * esc))
        _glyphs[nombre].draw(t)
        d = pen.getCommands()
        if d:
            partes.append(d)
        x += pos.x_advance * esc + extra
    return " ".join(partes), ancho


# ---------------------------------------------------------------- corona
def hoja(px, py, direccion, largo, ancho):
    """Hoja de laurel: lente apuntada, con la base en (px, py)."""
    c, s = math.cos(direccion), math.sin(direccion)

    def pt(u, v):
        return px + u * c - v * s, py + u * s + v * c

    b = pt(0, 0)
    punta = pt(largo, 0)
    a1, a2 = pt(largo * 0.22, ancho * 0.62), pt(largo * 0.68, ancho * 0.60)
    b1, b2 = pt(largo * 0.68, -ancho * 0.60), pt(largo * 0.22, -ancho * 0.62)
    return (
        f"M{n(b[0])} {n(b[1])}"
        f"C{n(a1[0])} {n(a1[1])} {n(a2[0])} {n(a2[1])} {n(punta[0])} {n(punta[1])}"
        f"C{n(b1[0])} {n(b1[1])} {n(b2[0])} {n(b2[1])} {n(b[0])} {n(b[1])}Z"
    )


def rama(cx, cy, radio, espejo):
    """Una rama de laurel. Se dibuja la derecha; la izquierda es su espejo."""
    signo = -1 if espejo else 1
    k = radio / 64.0

    def punto(grados, r=radio):
        a = math.radians(grados)
        return cx + signo * r * math.cos(a), cy + r * math.sin(a)

    def rel(dx, dy):
        return cx + signo * dx * radio, cy + dy * radio

    def tangente(grados):
        # dirección de avance hacia la punta (ángulo decreciente)
        a = math.radians(grados)
        return math.atan2(-math.cos(a), signo * math.sin(a))

    formas, tallos, bayas = [], [], []

    # tallo: cola recta que cruza el centro por abajo y luego el arco hasta la punta
    union, fin = 75, -57
    cola = rel(-0.27, 1.125)
    c1 = rel(-0.08, 1.075)
    c2 = rel(0.114, 1.005)
    p0 = punto(union)
    arco = [punto(union + (fin - union) * i / 36) for i in range(1, 37)]
    tallos.append(
        f"M{n(cola[0])} {n(cola[1])}C{n(c1[0])} {n(c1[1])} {n(c2[0])} {n(c2[1])} {n(p0[0])} {n(p0[1])}"
        + "".join(f"L{n(x)} {n(y)}" for x, y in arco)
    )

    # (ángulo en el tallo, lado: +1 afuera / -1 adentro, apertura, largo, ancho)
    hojas = [
        (71, -1, 56, 31, 14),
        (62, +1, 50, 28, 13.5),
        (44, -1, 40, 28, 13.5),
        (35, +1, 50, 28, 13.5),
        (15, -1, 36, 26, 12.5),
        (7, +1, 48, 26, 12.5),
        (-13, -1, 34, 22, 10.5),
        (-20, +1, 44, 22, 10.5),
        (-37, -1, 30, 16, 7.2),
        (-43, +1, 40, 16, 7.2),
    ]
    for grados, lado, apertura, largo, ancho in hojas:
        px, py = punto(grados)
        giro = math.radians(apertura) * lado * signo
        formas.append(hoja(px, py, tangente(grados) + giro, largo * k, ancho * k))

    # hoja terminal en la punta y hoja de remate en la cola
    px, py = punto(fin)
    formas.append(hoja(px, py, tangente(fin) - math.radians(4) * signo, 15 * k, 6 * k))
    direccion_cola = math.atan2(cola[1] - c1[1], cola[0] - c1[0])
    formas.append(hoja(cola[0], cola[1], direccion_cola + math.radians(10) * signo, 18 * k, 9 * k))

    # bayas: una a media altura por dentro y otra junto a la cola
    ax, ay = punto(26)
    bx, by = punto(24, radio * 0.86)
    tallos.append(f"M{n(ax)} {n(ay)}L{n(bx)} {n(by)}")
    bayas.append((bx, by, 3.0 * k))
    ex, ey = rel(-0.105, 1.265)
    sx, sy = rel(-0.03, 1.06)
    tallos.append(f"M{n(sx)} {n(sy)}L{n(ex)} {n(ey)}")
    bayas.append((ex, ey, 3.0 * k))
    return formas, tallos, bayas


# ---------------------------------------------------------------- monograma
ASTA = (
    "M-3.4 -31L-19 -31"
    "C-29.5 -31 -37 -25.5 -37 -17"
    "C-37 -9.2 -32 -4.3 -26.3 -4.6"
    "C-24.4 -4.7 -23 -5.9 -22.6 -7.8"
    "L-25.8 -10"
    "C-28.4 -8.6 -30.6 -11 -30.6 -16.8"
    "C-30.6 -21.8 -26.6 -24.6 -20 -24.6"
    "L-20 22.4Q-20 26.6 -25.6 26.6L-25.6 31L-3.4 31L-3.4 26.6Q-9 26.6 -9 22.4"
    "L-9 -22.4Q-9 -26.6 -3.4 -26.6Z"
)


def monograma(cx, cy, escala):
    t = f"translate({n(cx)} {n(cy)}) scale({n(escala)})"
    return (
        f'<g transform="{t}">'
        f'<path d="{ASTA}"/><circle cx="-25.6" cy="-11.4" r="3.9"/>'
        f'<g transform="rotate(180)"><path d="{ASTA}"/><circle cx="-25.6" cy="-11.4" r="3.9"/></g>'
        f'<rect x="-9.5" y="-1.6" width="19" height="3.2"/>'
        f"</g>"
    )


def emblema(cx, cy, radio):
    partes = []
    for espejo in (False, True):
        formas, tallos, bayas = rama(cx, cy, radio, espejo)
        partes.append(f'<path d="{"".join(formas)}"/>')
        partes.append(
            f'<path d="{"".join(tallos)}" fill="none" stroke="currentColor" '
            f'stroke-width="{n(radio * 0.028)}" stroke-linecap="round" stroke-linejoin="round"/>'
        )
        for bx, by, tam in bayas:
            partes.append(f'<circle cx="{n(bx)}" cy="{n(by)}" r="{n(tam)}"/>')
    partes.append(monograma(cx, cy + radio * 0.01, radio * 0.9 / 64))
    return "".join(partes)


def svg(ancho, alto, cuerpo, color, titulo="Hotel Don Vicente"):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {n(ancho)} {n(alto)}" '
        f'width="{n(ancho)}" height="{n(alto)}" role="img" aria-label="{titulo}" '
        f'fill="currentColor" color="{color}">'
        f"<title>{titulo}</title>{cuerpo}</svg>\n"
    )


def escribir(nombre, contenido):
    os.makedirs(SALIDA, exist_ok=True)
    with open(os.path.join(SALIDA, nombre), "w", encoding="utf-8") as fh:
        fh.write(contenido)
    print("escrito", nombre)


def main():
    # vertical
    d_nombre, _ = texto("Don Vicente", 60, 200, 246)
    d_hotel, _ = texto("HOTEL", 21, 200 + 21 * 0.17, 280, espaciado=0.34)
    vertical = emblema(200, 92, 66) + f'<path d="{d_nombre}"/><path d="{d_hotel}"/>'
    escribir("logo.svg", svg(400, 298, vertical, BORDO))
    escribir("logo-negro.svg", svg(400, 298, vertical, "#000000"))

    # horizontal
    d_nombre_h, ancho_n = texto("Don Vicente", 40, 0, 0)
    d_hotel_h, _ = texto("HOTEL", 13.5, 0, 0, espaciado=0.36)
    x_texto = 116 + ancho_n / 2
    horizontal = (
        emblema(52, 48, 36)
        + f'<path transform="translate({n(x_texto)} 56)" d="{d_nombre_h}"/>'
        + f'<path transform="translate({n(x_texto + 13.5 * 0.18)} 78)" d="{d_hotel_h}"/>'
    )
    escribir("logo-horizontal.svg", svg(116 + ancho_n + 6, 100, horizontal, BORDO))

    # emblema solo
    escribir("emblema.svg", svg(160, 160, emblema(80, 74, 56), BORDO))


if __name__ == "__main__":
    main()
