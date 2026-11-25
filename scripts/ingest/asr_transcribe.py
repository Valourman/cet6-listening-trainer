"""faster-whisper 转写：产出带时间戳的 ASR 分段（docs/06 §3 方案 A 的时间骨架）。

只负责「时间 + 大致文字」，文字错误由 align-timestamps.ts 用原文比对消化掉。

用法：
    scripts/.venv/Scripts/python.exe scripts/ingest/asr_transcribe.py \
        assets/processed/2023-06/set1.mp3 -o assets/processed/2023-06/set1.asr.json

国内下载模型需要镜像：
    export HF_ENDPOINT=https://hf-mirror.com
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

DEFAULT_INITIAL_PROMPT = (
    "College English Test, Band 4 and Band 6, Listening Comprehension. "
    "Section A. Section B. Section C. "
    "Directions: In this section, you will hear two long conversations, two passages, and three recordings. "
    "Conversation 1. Conversation 2. Passage 1. Passage 2. Recording 1. "
    "Questions 1 to 4 are based on the conversation you have just heard."
)


def main() -> int:
    parser = argparse.ArgumentParser(description="faster-whisper 转写，输出 JSON 分段")
    parser.add_argument("audio", help="音频文件路径")
    parser.add_argument("-o", "--out", help="输出 JSON 路径，默认与音频同目录的 <stem>.asr.json")
    parser.add_argument(
        "--model",
        default="small",
        help="模型大小：tiny/base/small/medium/large-v3/large-v3-turbo/distil-large-v3",
    )
    parser.add_argument("--device", default="cpu")
    parser.add_argument("--compute-type", default="int8")
    parser.add_argument("--language", default="en")
    parser.add_argument("--beam-size", type=int, default=5)
    parser.add_argument("--no-vad", action="store_true", help="关闭 VAD 过滤")
    parser.add_argument("--min-silence-ms", type=int, default=450, help="VAD 静音切分阈值（毫秒）")
    parser.add_argument("--speech-pad-ms", type=int, default=200, help="VAD 语音前后保留缓冲（毫秒）")
    parser.add_argument(
        "--initial-prompt",
        default=DEFAULT_INITIAL_PROMPT,
        help="考试域引导 Prompt（默认使用 CET 听力术语引导）",
    )
    parser.add_argument("--no-prompt", action="store_true", help="关闭 initial_prompt")
    parser.add_argument("--cpu-threads", type=int, default=0, help="CPU 线程数，0 表示由 ctranslate2 决定")
    parser.add_argument("--no-words", action="store_true", help="不输出词级时间戳（更快）")
    parser.add_argument("--limit-sec", type=float, default=0, help="只转写前 N 秒（调试用）")
    args = parser.parse_args()

    audio = Path(args.audio)
    if not audio.exists():
        print(f"音频不存在：{audio}", file=sys.stderr)
        return 1

    out = Path(args.out) if args.out else audio.with_suffix(".asr.json")

    # 镜像必须在导入 huggingface_hub 之前生效
    if not os.environ.get("HF_ENDPOINT"):
        os.environ["HF_ENDPOINT"] = "https://hf-mirror.com"
        print(f"未设置 HF_ENDPOINT，自动使用 {os.environ['HF_ENDPOINT']}")

    from faster_whisper import WhisperModel

    print(f"加载模型 {args.model} ({args.device}/{args.compute_type}) …", flush=True)
    t0 = time.time()
    kwargs = {}
    if args.cpu_threads > 0:
        kwargs["cpu_threads"] = args.cpu_threads
    model = WhisperModel(args.model, device=args.device, compute_type=args.compute_type, **kwargs)
    print(f"模型就绪，耗时 {time.time() - t0:.1f}s", flush=True)

    t1 = time.time()
    prompt_text = None if args.no_prompt else (args.initial_prompt.strip() or None)
    segments_iter, info = model.transcribe(
        str(audio),
        language=args.language,
        beam_size=args.beam_size,
        initial_prompt=prompt_text,
        vad_filter=not args.no_vad,
        vad_parameters={
            "min_silence_duration_ms": max(100, args.min_silence_ms),
            "speech_pad_ms": max(0, args.speech_pad_ms),
        },
        condition_on_previous_text=False,
        word_timestamps=not args.no_words,
    )

    total = info.duration or 0
    limit = args.limit_sec or total
    segments: list[dict] = []
    words: list[dict] = []
    last_report = 0.0

    for seg in segments_iter:
        if seg.start >= limit:
            break
        text = seg.text.strip()
        if not text:
            continue
        segments.append(
            {
                "startMs": int(round(seg.start * 1000)),
                "endMs": int(round(seg.end * 1000)),
                "text": text,
                "avgLogprob": round(float(seg.avg_logprob), 4),
                "noSpeechProb": round(float(seg.no_speech_prob), 4),
            }
        )
        for w in seg.words or []:
            token = w.word.strip()
            if not token:
                continue
            words.append(
                {
                    "word": token,
                    "startMs": int(round(w.start * 1000)),
                    "endMs": int(round(w.end * 1000)),
                }
            )
        now = time.time()
        if now - last_report > 5:
            last_report = now
            pct = (seg.end / total * 100) if total else 0
            print(
                f"  {seg.end:7.1f}s / {total:.0f}s ({pct:5.1f}%) 段 {len(segments)} 词 {len(words)}",
                flush=True,
            )

    elapsed = time.time() - t1
    payload = {
        "audio": str(audio).replace("\\", "/"),
        "model": args.model,
        "computeType": args.compute_type,
        "language": info.language,
        "languageProbability": round(float(info.language_probability), 4),
        "durationMs": int(round(total * 1000)),
        "elapsedSec": round(elapsed, 1),
        "realtimeFactor": round(elapsed / total, 3) if total else None,
        "segments": segments,
        "words": words,
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

    print(f"\n完成：{len(segments)} 段 / {len(words)} 词，用时 {elapsed:.1f}s（{elapsed / total:.2f}x 实时）")
    print(f"输出 {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
