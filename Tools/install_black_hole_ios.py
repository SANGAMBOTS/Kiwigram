"""Install the pinned BlackHoleDelete module into a Telegram-iOS checkout."""
import argparse
from pathlib import Path
import subprocess
import tempfile
import textwrap

REV = "95027dc002ca480a751472f632f7a38dd11dffcc"
URL = "https://github.com/riveauxmia/telegram-black-hole-delete.git"


def install(root, source):
    def read(path):
        return subprocess.check_output(["git", "-C", str(source), "show", REV + ":" + path])

    ui = root / "submodules/TelegramUI"
    build = ui / "BUILD"
    controller = next((p for p in (ui / "Sources/ChatController.swift",
                                   ui / "Sources/Chat/ChatController.swift") if p.exists()), None)
    if not controller or not build.exists():
        raise SystemExit("Expected a Telegram-iOS checkout with TelegramUI sources.")
    files = {}
    for name in ("BUILD", "Resources/BlackHole.metal", "Resources/BlackHoleDisk.png",
                 "Sources/BlackHoleDeleteAnimator.swift", "Sources/BlackHoleTimeline.swift"):
        files[ui / "Components/Chat/BlackHoleDelete" / name] = read("BlackHoleDelete/" + name)
    files[controller.with_name("ChatControllerBlackHoleClear.swift")] = read(
        "Integration/ChatControllerBlackHoleClear.swift")
    for path, data in files.items():
        if path.exists() and path.read_bytes() != data:
            raise SystemExit(f"Preserving different local file {path}")

    deps = build.read_text(encoding="utf8")
    code = controller.read_text(encoding="utf8")
    target = '"//submodules/TelegramUI/Components/Chat/BlackHoleDelete"'
    marker = '        "//submodules/TelegramUI/Components/Chat/ChatHistoryListViewBackend",'
    if target not in deps:
        if deps.count(marker) != 1:
            raise SystemExit("Unrecognized TelegramUI dependency layout")
        deps = deps.replace(marker, "        " + target + ",\n" + marker)
    start = code.index("func beginClearHistory(type: InteractiveHistoryClearingType)")
    end = code.index("\n    }", start)
    body = code[start:end]
    if "self.prepareBlackHoleClearAnimation()" not in body:
        capture = body.index("        self.updateChatPresentationInterfaceState(")
        undo = body.index("        self.present(UndoOverlayController(")
        if not (capture < body.index("historyAppearsCleared = true") < undo
                and body.endswith("}), in: .current)") and "value == .undo" in body):
            raise SystemExit("Unrecognized clear-history implementation")
        body = (body[:capture] + "        let animateClear = self.prepareBlackHoleClearAnimation()\n"
                + body[capture:undo] + "        let presentClearUndo: () -> Void = {\n"
                + textwrap.indent(body[undo:], "    ") + """
        }
        if let animateClear = animateClear {
            animateClear(presentClearUndo)
        } else {
            presentClearUndo()
        }""")
        code = code[:start] + body + code[end:]
    files[build] = deps.encode()
    files[controller] = code.encode()
    for path, data in files.items():
        if not path.exists() or path.read_bytes() != data:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
    print("BlackHoleDelete installed in", ui)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    parser.add_argument("--source", type=Path, help="Existing telegram-black-hole-delete git clone")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as temp:
        if not args.source:
            subprocess.run(["git", "clone", "--no-checkout", URL, temp], check=True)
        install(args.checkout, args.source or Path(temp))
