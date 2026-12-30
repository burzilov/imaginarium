import json
import math
import os
import sys
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ROOT / "test-decks" / "demo")
TITLES = [
    "Летучий фонарь", "Часы в облаках", "Хрустальный кит", "Мост из звёзд",
    "Сонный маяк", "Бумажный корабль", "Ключ от луны", "Сад зеркал",
    "Воздушный трамвай", "Театр теней", "Остров тишины", "Птица-компас",
    "Лестница в небо", "Зонт от комет", "Стеклянный лес", "Поезд сквозь туман",
    "Спящий великан", "Музыка дождя", "Город на ладони", "Забытый чемодан",
    "Мельница ветров", "Книга снов", "Рыба в небе", "Золотой клубок",
    "Свеча на волне", "Окно в лето", "Замок из песка", "Зеркальное озеро",
    "Колесо времени", "Крылья из листьев", "Дверь в никуда", "Маяк пустыни",
    "Звёздный садовник", "Тихий причал", "Облачный слон", "Ночной карнавал",
]

PALETTES = [
    ((18, 24, 62), (76, 46, 118), (242, 194, 96)),
    ((16, 44, 64), (36, 98, 122), (246, 211, 136)),
    ((46, 20, 56), (118, 44, 86), (250, 178, 102)),
    ((22, 34, 68), (52, 74, 136), (168, 224, 245)),
    ((32, 26, 58), (88, 62, 124), (240, 148, 168)),
    ((18, 46, 48), (44, 108, 92), (248, 216, 122)),
]

def lerp(a, b, t):
    return int(a + (b - a) * t)

def render_card(idx, w, h):
    c1, c2, acc = PALETTES[(idx - 1) % len(PALETTES)]
    img = Image.new("RGB", (w, h), c1)
    draw = ImageDraw.Draw(img)

    # Vertical sky gradient
    for y in range(h):
        t = y / max(1, h - 1)
        col = (lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t))
        draw.line([(0, y), (w, y)], fill=col)

    # Starry dots
    for s in range(28):
        sx = int(((idx * 73 + s * 131) % 97) / 97.0 * w)
        sy = int(((idx * 41 + s * 89) % 61) / 97.0 * h)
        r = max(1, int((s % 3 + 1) * w / 420))
        draw.ellipse([sx - r, sy - r, sx + r, sy + r], fill=(255, 244, 214))

    # Surreal moon / portal
    cx = int(w * (0.32 + ((idx * 17) % 36) / 100.0))
    cy = int(h * (0.24 + ((idx * 13) % 22) / 100.0))
    mr = int(w * (0.14 + (idx % 4) * 0.03))
    draw.ellipse([cx - mr, cy - mr, cx + mr, cy + mr], fill=acc)
    if idx % 2 == 0:
        # Crescent cutout
        off = int(mr * 0.42)
        draw.ellipse([cx - mr + off, cy - mr - off // 3, cx + mr + off, cy + mr - off // 3], fill=c1)

    # Rolling surreal hills / waves
    for layer in range(3):
        base_y = int(h * (0.60 + layer * 0.12))
        pts = [(0, h), (0, base_y)]
        for x in range(0, w + 12, 12):
            amp = h * (0.045 - layer * 0.008)
            freq = (2.0 + (idx % 3) + layer) * math.pi / w
            y = base_y + int(math.sin(x * freq + idx * 0.9 + layer) * amp)
            pts.append((x, y))
        pts.append((w, h))
        shade = (
            max(8, c1[0] - layer * 4 + layer * 10),
            max(10, c1[1] - layer * 3 + layer * 8),
            max(22, c1[2] + layer * 14),
        )
        draw.polygon(pts, fill=shade)

    # Floating geometric surreal motif in center
    mx, my = w // 2, int(h * 0.52)
    rad = int(w * 0.18)
    draw.ellipse([mx - rad, my - rad, mx + rad, my + rad], outline=acc, width=max(2, w // 120))
    for k in range(6):
        ang = (idx * 0.4) + k * math.pi / 3
        px = mx + int(math.cos(ang) * rad * 1.25)
        py = my + int(math.sin(ang) * rad * 1.25)
        draw.line([(mx, my), (px, py)], fill=acc, width=max(1, w // 180))

    # Golden ornamental frame
    pad = max(8, w // 24)
    draw.rectangle([pad, pad, w - pad, h - pad], outline=acc, width=max(2, w // 140))
    return img

for sub in ("full", "thumb"):
    os.makedirs(os.path.join(OUT_DIR, sub), exist_ok=True)

cards = []
for i, title in enumerate(TITLES, start=1):
    num = f"{i:03d}"
    full_img = render_card(i, 640, 960)
    full_img.save(os.path.join(OUT_DIR, "full", f"{num}.webp"), "WEBP", quality=86)
    thumb_img = full_img.resize((320, 480), Image.Resampling.LANCZOS)
    thumb_img.save(os.path.join(OUT_DIR, "thumb", f"{num}.webp"), "WEBP", quality=82)
    cards.append({
        "id": f"demo-{num}",
        "thumb": f"thumb/{num}.webp",
        "full": f"full/{num}.webp",
        "title": title,
        "author": "Демо-коллекция",
        "year": "2026",
    })

manifest = {
    "id": "demo",
    "name": "Демо-колода снов",
    "description": "36 тестовых сюрреалистичных карточек для проверки партии",
    "cover": "thumb/001.webp",
    "cards": cards,
}
with open(os.path.join(OUT_DIR, "deck.json"), "w", encoding="utf-8") as f:
    json.dump(manifest, f, ensure_ascii=False, indent=2)

print(f"Generated {len(cards)} demo cards in {OUT_DIR}")
