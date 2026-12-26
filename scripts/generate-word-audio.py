#!/usr/bin/env python3
"""
產生單字語音檔（美式英文），一個單字一個檔案，App 用到才下載。

用法：pnpm generate-word-audio
輸出：public/audio/words-v1/<單字>.m4a（已經有的不重做；換語音時請改資料夾版本，見 word-audio-path.ts）
單字來源：官方單字題庫與 scripts/common-words.txt
"""

import asyncio
import functools
import importlib.util
import json
import subprocess
import sys
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parent.parent

# 合成、裁切靜音與轉檔沿用題庫語音包的流程
spec = importlib.util.spec_from_file_location(
    "packs", ROOT / "scripts" / "generate-audio-packs.py"
)
packs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(packs)
packs.VOICE = "en-US-AriaNeural"
packs.edge_tts.Communicate = functools.partial(edge_tts.Communicate, rate="-10%")


async def main() -> None:
    words: dict[str, str] = json.loads(
        subprocess.run(
            ["node", str(ROOT / "scripts" / "export-word-audio.mjs")],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=True,
        ).stdout
    )
    encoder = packs.detect_aac_encoder()
    sem = asyncio.Semaphore(packs.CONCURRENCY)
    todo = [
        (text, dest)
        for path, text in words.items()
        if not (dest := ROOT / "public" / path.lstrip("/")).exists()
    ]
    print(f"共 {len(words)} 個，需產生 {len(todo)} 個", flush=True)
    if todo:
        todo[0][1].parent.mkdir(parents=True, exist_ok=True)

    done = failed = 0

    async def run(text: str, dest: Path) -> None:
        nonlocal done, failed
        try:
            await packs.synthesize_clip(text, dest, encoder, sem)
        except RuntimeError as error:
            failed += 1
            print(error, file=sys.stderr, flush=True)
        done += 1
        if done % 500 == 0:
            print(f"{done}/{len(todo)}", flush=True)

    await asyncio.gather(*(run(*item) for item in todo))
    print(f"完成，失敗 {failed} 個（再執行一次會補做）", flush=True)
    sys.exit(1 if failed else 0)


asyncio.run(main())
