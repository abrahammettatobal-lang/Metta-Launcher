"""Genera el logo y los iconos de la app desde la cuadrícula de abajo.

Uso: python3 scripts/build-logo.py   (necesita Pillow; android/ios usan `npx tauri icon`)

Cada tamaño se dibuja con píxeles enteros en vez de reducir uno grande: así el
icono se ve nítido también en la barra de tareas.
"""
import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
COLORS = {"k": (22, 28, 63), "g": (98, 189, 76), "y": (255, 197, 38), "o": (207, 142, 0)}
SKY = (125, 180, 252)

BIG = """
.kkkkkkk......kkkkkkk.
.kgggggkk....kkgggggk.
kkggggggk....kggggggkk
kgggyggggk..kgggggyggk
kgygyygggkkkkgggygyggk
kyyyyyygyykkgggyyyyygk
kyyyyyygyygggygyyyyyyk
kyyyyyyyyyygyyyyyyyyyk
kyyyyyyyyyyyyyyyyyyyyk
kyyyyykyyyyyyyykyyyyyk
kyyyyykkyyyyyykkyyyyyk
kyyyyyk.kyyyyk.kyyyyyk
kyyyyyk.kkkkkk.kyyyyyk
kyyyyyk........kyyyyyk
kyyyyyk........kyyyyyk
koooook........koooook
koooook........koooook
kkkkkkk........kkkkkkk
""".split()

# Versión con menos detalle para los tamaños en los que la grande no cabe bien.
SMALL = """
.kkkk....kkkk.
kggggk..kggggk
kggyggkkggyggk
kyyyyyggyyyyyk
kyyyyyyyyyyyyk
kyyykyyyykyyyk
kyyykkyykkyyyk
kyyyk.kk.kyyyk
kyyyk....kyyyk
koook....koook
kkkkk....kkkkk
""".split()


def pick(size):
    """Dibujo y escala entera que mejor llenan el icono."""
    fits = [(g, s) for g in (BIG, SMALL) for s in range(1, size) if len(g[0]) * s <= size * 0.94]
    big = [f for f in fits if f[0] is BIG and len(BIG[0]) * f[1] >= size * 0.66]
    if size >= 48 and big:
        # Cerca de tres cuartos del ancho: deja aire de cielo alrededor.
        return min(big, key=lambda f: abs(len(BIG[0]) * f[1] / size - 0.78))
    return max(fits, key=lambda f: len(f[0][0]) * f[1])


def letter(img, grid, s):
    x0 = (img.width - len(grid[0]) * s) // 2
    y0 = (img.height - len(grid) * s) // 2
    for j, row in enumerate(grid):
        for i, c in enumerate(row):
            if c != ".":
                img.paste((*COLORS[c], 255), (x0 + i * s, y0 + j * s, x0 + (i + 1) * s, y0 + (j + 1) * s))


def tile(size, corners=True):
    """Cuadro de cielo con la M; las esquinas van recortadas en escalón."""
    img = Image.new("RGBA", (size, size), (*SKY, 255))
    grid, s = pick(size)
    letter(img, grid, s)
    if corners:
        steps = [(0, 2), (1, 1)] if size >= 48 else [(0, 1)]
        for row, n in steps:
            for x in (0, size - n * s):
                for y in (row * s, size - (row + 1) * s):
                    img.paste((0, 0, 0, 0), (x, y, x + n * s, y + s))
    return img


def mac(size):
    """macOS deja margen alrededor del icono."""
    if size < 64:
        return tile(size)
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    inner = tile(round(size * 0.8 / 2) * 2)
    img.paste(inner, ((size - inner.width) // 2,) * 2)
    return img


def main():
    icons = ROOT / "src-tauri/icons"
    with tempfile.TemporaryDirectory() as tmp:
        master = Path(tmp) / "master.png"
        tile(1024, corners=False).save(master)
        subprocess.run(["npx", "tauri", "icon", str(master), "-o", f"{tmp}/out"], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
        for name in ("android", "ios"):
            shutil.copytree(f"{tmp}/out/{name}", icons / name, dirs_exist_ok=True)
    for name, size in {"32x32": 32, "64x64": 64, "128x128": 128, "128x128@2x": 256, "icon": 512, "StoreLogo": 50}.items():
        tile(size).save(icons / f"{name}.png", optimize=True)
    for size in (30, 44, 71, 89, 107, 142, 150, 284, 310):
        tile(size).save(icons / f"Square{size}x{size}Logo.png", optimize=True)
    sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
    frames = [tile(s) for s in sizes]
    frames[-1].save(icons / "icon.ico", sizes=[(s, s) for s in sizes], append_images=frames[:-1])
    frames = [mac(s) for s in (16, 32, 64, 128, 256, 512, 1024)]
    frames[-1].save(icons / "icon.icns", append_images=frames[:-1])

    tile(1024).save(ROOT / "src/assets/metta-logo.png", optimize=True)
    tile(256).save(ROOT / "public/logo.png", optimize=True)
    tile(256).save(ROOT / "web/public/metta-logo.png", optimize=True)
    tile(256).save(ROOT / "web/public/favicon.png", optimize=True)
    # Dentro de la app va la letra sola, sobre el cielo de la propia interfaz.
    mark = Image.new("RGBA", (240, 240), (0, 0, 0, 0))
    letter(mark, BIG, 10)
    mark.save(ROOT / "public/metta-logo.png", optimize=True)


if __name__ == "__main__":
    main()
