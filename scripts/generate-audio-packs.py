#!/usr/bin/env python3
"""
為 Practions 標準題庫產生高品質臺灣國語（含中英混讀）離線語音包。

用法：
  pnpm generate-audio                 # 產生全部標準題庫的語音包
  pnpm generate-audio accounting      # 只產生指定題庫（同時保留其他題庫的 manifest 紀錄）

輸出：
  public/audio/<subjectId>.<hash>.pack
  public/audio/manifest.json
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / ".audio-cache"
OUT_DIR = ROOT / "public" / "audio"

VOICE = "zh-TW-HsiaoChenNeural"
BITRATE = "32k"
SAMPLE_RATE = "24000"
MIME = "audio/mp4"
CONCURRENCY = 8
MAX_RETRIES = 5


def detect_aac_encoder() -> str:
    """macOS 優先用 CoreAudio aac_at（語音壓縮品質極佳），其他平台退回 ffmpeg 內建 aac。"""
    proc = subprocess.run(
        ["ffmpeg", "-hide_banner", "-encoders"],
        capture_output=True,
        text=True,
        check=True,
    )
    return "aac_at" if "aac_at" in proc.stdout else "aac"


def load_scripts() -> dict[str, list[dict[str, str]]]:
    proc = subprocess.run(
        ["node", str(ROOT / "scripts" / "export-audio-scripts.mjs")],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(proc.stdout)


def clip_cache_key(text: str, encoder: str) -> str:
    payload = f"v1|{VOICE}|{encoder}|{BITRATE}|{SAMPLE_RATE}|{text}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()[:24]


async def synthesize_clip(
    text: str,
    dest: Path,
    encoder: str,
    sem: asyncio.Semaphore,
) -> None:
    if dest.exists() and dest.stat().st_size > 0:
        return

    async with sem:
        if dest.exists() and dest.stat().st_size > 0:
            return

        last_err: Exception | None = None
        for attempt in range(1, MAX_RETRIES + 1):
            tmp_mp3: Path | None = None
            tmp_m4a: Path | None = None
            try:
                with tempfile.NamedTemporaryFile(
                    suffix=".mp3", delete=False
                ) as f_mp3:
                    tmp_mp3 = Path(f_mp3.name)
                tmp_m4a = dest.with_suffix(".tmp.m4a")

                communicate = edge_tts.Communicate(text, voice=VOICE)
                await communicate.save(str(tmp_mp3))

                proc = await asyncio.create_subprocess_exec(
                    "ffmpeg",
                    "-y",
                    "-loglevel",
                    "error",
                    "-i",
                    str(tmp_mp3),
                    "-c:a",
                    encoder,
                    "-b:a",
                    BITRATE,
                    "-ar",
                    SAMPLE_RATE,
                    "-ac",
                    "1",
                    "-movflags",
                    "+faststart",
                    str(tmp_m4a),
                    stdout=asyncio.subprocess.DEVNULL,
                    stderr=asyncio.subprocess.PIPE,
                )
                _, stderr = await proc.communicate()
                if proc.returncode != 0:
                    raise RuntimeError(
                        f"ffmpeg 轉檔失敗：{stderr.decode('utf-8', 'replace')}"
                    )

                os.replace(tmp_m4a, dest)
                return
            except Exception as exc:  # noqa: BLE001
                last_err = exc
                if tmp_m4a and tmp_m4a.exists():
                    tmp_m4a.unlink(missing_ok=True)
                if attempt < MAX_RETRIES:
                    await asyncio.sleep(min(2.0 * attempt, 8.0))
            finally:
                if tmp_mp3 and tmp_mp3.exists():
                    tmp_mp3.unlink(missing_ok=True)

        raise RuntimeError(f"語音產生失敗（{text[:30]}...）：{last_err}")


def build_pack(
    subject_id: str,
    items: list[dict[str, str]],
    clip_paths: dict[str, Path],
) -> dict[str, object]:
    entries: dict[str, list[int]] = {}
    payload_parts: list[bytes] = []
    offset = 0

    for item in items:
        qid = item["id"]
        data = clip_paths[qid].read_bytes()
        entries[qid] = [offset, len(data)]
        payload_parts.append(data)
        offset += len(data)

    header_bytes = json.dumps(
        {"mime": MIME, "entries": entries},
        ensure_ascii=False,
        separators=(",", ":"),
    ).encode("utf-8")
    pack_bytes = (
        struct.pack(">I", len(header_bytes)) + header_bytes + b"".join(payload_parts)
    )
    pack_hash = hashlib.sha256(pack_bytes).hexdigest()[:8]
    filename = f"{subject_id}.{pack_hash}.pack"

    # 移除同科目的舊版 .pack 檔
    for old in OUT_DIR.glob(f"{subject_id}.*.pack"):
        if old.name != filename:
            old.unlink()

    (OUT_DIR / filename).write_bytes(pack_bytes)
    return {
        "file": filename,
        "hash": pack_hash,
        "bytes": len(pack_bytes),
        "count": len(items),
    }


async def main() -> None:
    if not shutil.which("ffmpeg"):
        print("找不到 ffmpeg，請先安裝 ffmpeg。", file=sys.stderr)
        sys.exit(1)

    encoder = detect_aac_encoder()
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    all_scripts = load_scripts()
    requested = sys.argv[1:]
    target_ids = requested if requested else list(all_scripts.keys())

    for sid in target_ids:
        if sid not in all_scripts:
            print(f"找不到標準題庫：{sid}", file=sys.stderr)
            sys.exit(1)

    manifest_path = OUT_DIR / "manifest.json"
    packs_manifest: dict[str, dict[str, object]] = {}
    if manifest_path.exists():
        try:
            existing = json.loads(manifest_path.read_text(encoding="utf-8"))
            if isinstance(existing.get("packs"), dict):
                packs_manifest.update(existing["packs"])
        except Exception:  # noqa: BLE001
            pass

    sem = asyncio.Semaphore(CONCURRENCY)

    for sid in target_ids:
        items = all_scripts[sid]
        t0 = time.monotonic()
        clip_paths: dict[str, Path] = {}
        todo: list[tuple[str, Path]] = []

        for item in items:
            key = clip_cache_key(item["text"], encoder)
            path = CACHE_DIR / f"{key}.m4a"
            clip_paths[item["id"]] = path
            if not (path.exists() and path.stat().st_size > 0):
                todo.append((item["text"], path))

        print(
            f"[{sid}] 共 {len(items)} 題（需合成 {len(todo)} 題，快取命中 {len(items) - len(todo)} 題）...",
            flush=True,
        )

        done_count = 0

        async def run_one(text: str, path: Path) -> None:
            nonlocal done_count
            await synthesize_clip(text, path, encoder, sem)
            done_count += 1
            if done_count % 50 == 0 or done_count == len(todo):
                print(
                    f"  [{sid}] 合成進度 {done_count}/{len(todo)}",
                    flush=True,
                )

        if todo:
            await asyncio.gather(*(run_one(text, path) for text, path in todo))

        info = build_pack(sid, items, clip_paths)
        packs_manifest[sid] = info
        elapsed = time.monotonic() - t0
        mb = info["bytes"] / (1024 * 1024)
        print(
            f"[{sid}] 完成：{info['file']}（{mb:.2f} MB，耗時 {elapsed:.1f}s）",
            flush=True,
        )

    manifest = {
        "version": 1,
        "voice": VOICE,
        "mime": MIME,
        "packs": {k: packs_manifest[k] for k in sorted(packs_manifest.keys())},
    }
    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    total_mb = sum(p["bytes"] for p in manifest["packs"].values()) / (1024 * 1024)
    print(f"全部完成！manifest.json 已更新，總計 {total_mb:.2f} MB。", flush=True)


if __name__ == "__main__":
    asyncio.run(main())
