import os
from pathlib import Path
import subprocess
import sys
import time
import urllib.request
import json
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
PORT = int(os.environ.get("E2E_PORT", "18085"))
BASE_URL = f"http://127.0.0.1:{PORT}"
SHOT_DIR = os.path.abspath(os.environ.get("E2E_SHOT_DIR", ROOT / "verify-shots"))
SERVER = os.path.abspath(os.environ.get("IMAGINARIUM_SERVER", ROOT / "imaginarium-server"))
DECKS_DIR = os.path.abspath(os.environ.get("IMAGINARIUM_DECKS", ROOT / "decks"))

def wait_for_health(url, timeout=10.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(0.15)
    return False

def check_no_hscroll(page, label):
    dims = page.evaluate("() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })")
    if dims["sw"] > dims["iw"] + 1:
        raise AssertionError(f"Horizontal scroll detected on {label}: scrollWidth={dims['sw']} > innerWidth={dims['iw']}")

def attach_error_listeners(page, errors, label):
    page.on("console", lambda msg: errors.append(f"[{label} console.{msg.type}] {msg.text}") if msg.type == "error" else None)
    page.on("pageerror", lambda exc: errors.append(f"[{label} pageerror] {exc}"))
    page.on("requestfailed", lambda req: errors.append(f"[{label} reqfailed] {req.url} ({req.failure})") if "ws?" not in req.url else None)

def main():
    # Start real Go server serving built frontend + decks
    os.makedirs(SHOT_DIR, exist_ok=True)
    proc = subprocess.Popen(
        [
            SERVER,
            "--addr", f"127.0.0.1:{PORT}",
            "--web-dir", str(ROOT / "frontend" / "dist"),
            "--decks-dir", DECKS_DIR,
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )
    try:
        if not wait_for_health(f"{BASE_URL}/api/health"):
            raise RuntimeError("Server failed to start")

        with urllib.request.urlopen(f"{BASE_URL}/api/decks") as resp:
            decks_data = json.loads(resp.read().decode())
            assert len(decks_data["decks"]) >= 1, f"Expected at least one deck, got {decks_data}"
            print(f"API /api/decks OK: {len(decks_data['decks'])} deck(s), {decks_data['decks'][0]['cardCount']} cards")

        errors = []
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, executable_path=os.environ.get("CHROME_PATH") or None)

            ctx1 = browser.new_context(viewport={"width": 360, "height": 740}, has_touch=True, is_mobile=True)
            ctx2 = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
            ctx3 = browser.new_context(viewport={"width": 1024, "height": 768})
            ctx_board = browser.new_context(viewport={"width": 1280, "height": 800})

            p1 = ctx1.new_page()
            p2 = ctx2.new_page()
            p3 = ctx3.new_page()
            board = ctx_board.new_page()

            attach_error_listeners(p1, errors, "p1-360")
            attach_error_listeners(p2, errors, "p2-390")
            attach_error_listeners(p3, errors, "p3-1024")
            attach_error_listeners(board, errors, "board-1280")

            # 1. Player 1 Home & Create Room
            p1.goto(BASE_URL, wait_until="networkidle")
            check_no_hscroll(p1, "p1 home")
            p1.screenshot(path=f"{SHOT_DIR}/01_home_360.png")

            p1.fill("input[placeholder='Как вас называть?']", "Алиса")
            p1.click("button[type='submit']")
            p1.wait_for_selector(".room-code-big", timeout=8000)
            room_code = p1.locator(".room-code-big").inner_text().strip()
            print(f"Created room: {room_code}")
            check_no_hscroll(p1, "p1 lobby")

            # 2. Players 2 and 3 join room
            for page, name in [(p2, "Борис"), (p3, "Вера")]:
                page.goto(f"{BASE_URL}/room/{room_code}", wait_until="networkidle")
                page.fill("input[placeholder='Как вас называть?']", name)
                page.click("button[type='submit']")
                page.wait_for_selector(".room-code-big", timeout=8000)

            p1.wait_for_selector("text=Игроки (3/8)", timeout=8000)
            p1.screenshot(path=f"{SHOT_DIR}/02_lobby_360.png")

            # 3. Open Board Monitor in lobby
            board.goto(f"{BASE_URL}/room/{room_code}/board", wait_until="networkidle")
            board.wait_for_selector(".board-lobby__code", timeout=8000)
            board.wait_for_selector("text=Игроки в комнате (3/8)", timeout=8000)
            board.screenshot(path=f"{SHOT_DIR}/03_board_lobby_1280.png")

            # 4. Verify concurrent room isolation (Room B)
            req = urllib.request.Request(
                f"{BASE_URL}/api/rooms",
                data=json.dumps({"name": "Игорь", "color": "teal"}).encode(),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req) as r:
                room_b = json.loads(r.read().decode())
                assert room_b["roomCode"] != room_code
                print(f"Concurrent room B created: {room_b['roomCode']}")

            # 5. Select a deck and start the game
            p1.locator(".deck-item").first.click()
            p1.wait_for_selector(".deck-item--checked")
            p1.click("button:has-text('Начать партию')")
            p1.wait_for_selector("text=Ваши карты (6)", timeout=8000)
            p2.wait_for_selector("text=Ваши карты (6)", timeout=8000)
            p3.wait_for_selector("text=Ваши карты (6)", timeout=8000)
            check_no_hscroll(p1, "p1 storyteller_pick")

            # Verify Room B is still unaffected in lobby
            with urllib.request.urlopen(f"{BASE_URL}/api/rooms/{room_b['roomCode']}") as r:
                rb_info = json.loads(r.read().decode())
                assert rb_info["phase"] == "lobby" and rb_info["playerCount"] == 1, f"Room B affected: {rb_info}"

            # 6. Player 1 opens fullscreen card zoom on 360px mobile & tests zoom controls
            p1.locator(".hand-panel .card-tile").first.dblclick()
            p1.wait_for_selector(".zoom-modal", timeout=5000)
            assert p1.locator(".zoom-modal__pct").inner_text().strip() == "100%"
            p1.click("button[aria-label='Приблизить']")
            pct_after = p1.locator(".zoom-modal__pct").inner_text().strip()
            assert pct_after != "100%", f"Expected zoom > 100%, got {pct_after}"
            print(f"Mobile 360px zoom verified: 100% -> {pct_after}")
            p1.screenshot(path=f"{SHOT_DIR}/04_zoom_360.png")

            # Select card from lightbox & submit text association
            p1.click("button:has-text('Выбрать для ассоциации')")
            p1.wait_for_selector(".selected-preview", timeout=5000)
            p1.fill("input[placeholder*='Слово, фраза']", "Полночный полёт слона")
            p1.click("button:has-text('Загадать ассоциацию')")

            # Wait for players_pick phase & capture board active track
            p2.wait_for_selector("text=«Полночный полёт слона»", timeout=8000)
            board.wait_for_selector(".board-association", timeout=8000)
            board.screenshot(path=f"{SHOT_DIR}/05_board_active_1280.png")

            # 7. Players 2 & 3 submit cards via fullscreen lightbox
            for page in (p2, p3):
                page.locator(".hand-panel .card-tile").first.dblclick()
                page.wait_for_selector(".zoom-modal", timeout=5000)
                page.click("button:has-text('Выложить эту карту')")

            # 8. Voting phase
            p2.wait_for_selector("text=Карты на столе", timeout=8000)
            p3.wait_for_selector("text=Карты на столе", timeout=8000)
            check_no_hscroll(p1, "p1 voting")

            # Verify anti-self-vote on Player 2
            p2.locator(".card-tile--own").dblclick()
            p2.wait_for_selector(".zoom-modal", timeout=5000)
            disabled_btn = p2.locator(".zoom-modal__action")
            assert disabled_btn.is_disabled(), "Expected own card vote button to be disabled"
            assert "Нельзя голосовать за свою карту" in disabled_btn.inner_text()
            print("Anti-self-vote UI block verified!")
            p2.click("button[aria-label='Закрыть']")

            # Players 2 & 3 vote for non-own cards
            for page in (p2, p3):
                page.locator(".card-tile:not(.card-tile--own)").first.dblclick()
                page.wait_for_selector(".zoom-modal", timeout=5000)
                page.click("button:has-text('Проголосовать за эту карту')")

            # 9. Reveal phase on mobile + board
            p1.wait_for_selector(".outcome-banner", timeout=8000)
            board.wait_for_selector(".board-card--reveal", timeout=8000)
            time.sleep(0.9)  # let elephant CSS transition finish
            check_no_hscroll(p1, "p1 reveal")
            p1.screenshot(path=f"{SHOT_DIR}/06_reveal_360.png")
            board.screenshot(path=f"{SHOT_DIR}/07_board_reveal_1280.png")

            # Verify at least one score changed or reveal summary rendered
            deltas = p1.locator(".score-delta-row").count()
            assert deltas == 3, f"Expected 3 score delta rows, got {deltas}"
            print("Reveal & elephant score update verified!")

            # 10. Advance to Round 2
            p1.click("button:has-text('Следующий раунд')")
            p1.wait_for_selector("text=Раунд 2", timeout=8000)
            p2.wait_for_selector("text=Раунд 2", timeout=8000)
            print("Advanced to Round 2 cleanly!")

            # 11. Page reload reconnect test for Player 2
            p2.reload(wait_until="networkidle")
            p2.wait_for_selector("text=Раунд 2", timeout=8000)
            p2.wait_for_selector("text=Ваши карты (6)", timeout=8000)
            print("Page reload reconnect for Player 2 verified!")

            browser.close()

        if errors:
            raise AssertionError("Browser errors detected:\n" + "\n".join(errors))

        # 12. Build clean visual verification contact sheet
        build_contact_sheet()
        print(f"ALL E2E CHECKS PASSED! Saved {SHOT_DIR}/contact-sheet.png")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except Exception:
            proc.kill()

def build_contact_sheet():
    # Top row: 4 mobile 360x740 shots scaled to 280x575
    mobile_files = [
        ("01_home_360.png", "Mobile 360px: Home"),
        ("02_lobby_360.png", "Mobile 360px: Lobby + QR"),
        ("04_zoom_360.png", "Mobile 360px: Fullscreen Zoom"),
        ("06_reveal_360.png", "Mobile 360px: Reveal + Track"),
    ]
    # Bottom row: 3 board 1280x800 shots scaled to 420x262
    board_files = [
        ("03_board_lobby_1280.png", "Board 1280px: Lobby + QR"),
        ("05_board_active_1280.png", "Board 1280px: Active Track"),
        ("07_board_reveal_1280.png", "Board 1280px: Reveal + Elephants"),
    ]

    pad = 20
    mw, mh = 300, 616
    bw, bh = 420, 263
    canvas_w = max(pad + 4 * (mw + pad), pad + 3 * (bw + pad))
    canvas_h = pad + 34 + mh + pad + 34 + bh + pad

    sheet = Image.new("RGB", (canvas_w, canvas_h), (12, 15, 34))
    draw = ImageDraw.Draw(sheet)

    y = pad
    for i, (fname, label) in enumerate(mobile_files):
        x = pad + i * (mw + pad)
        draw.text((x + 4, y + 6), label, fill=(247, 219, 150))
        im = Image.open(os.path.join(SHOT_DIR, fname)).convert("RGB").resize((mw, mh), Image.Resampling.LANCZOS)
        sheet.paste(im, (x, y + 28))

    y2 = y + 28 + mh + pad
    for i, (fname, label) in enumerate(board_files):
        x = pad + i * (bw + pad)
        draw.text((x + 4, y2 + 6), label, fill=(247, 219, 150))
        im = Image.open(os.path.join(SHOT_DIR, fname)).convert("RGB").resize((bw, bh), Image.Resampling.LANCZOS)
        sheet.paste(im, (x, y2 + 28))

    sheet.save(os.path.join(SHOT_DIR, "contact-sheet.png"), "PNG")

if __name__ == "__main__":
    main()
