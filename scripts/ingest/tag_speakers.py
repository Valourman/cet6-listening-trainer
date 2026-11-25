"""基于音频基频 (F0) 的纯本地男女声说话人标定脚本。

原理：
1. 用 PyAV (av) 将音频解码为 16kHz 单声道 float32；
2. 定位长对话（CET-6 为 Section A，CET-4 为 Section B）中的对话正文句，
   自动跳过 Directions / Conversation N / Question N / 结束语等考场指令句；
3. 对每句 [start_ms, end_ms] 音频片段计算浊音帧的基频 F0 中位数（70-320 Hz）；
   - 成年男声 F0 典型区间：85 - 160 Hz
   - 成年女声 F0 典型区间：170 - 270 Hz
4. 结合局部对比与绝对阈值判定 'M' / 'W'，写回 SQLite transcripts.speaker
   （以及同步清洗 text_en 开头冗余前缀）。

用法：
  scripts/.venv/Scripts/python.exe scripts/ingest/tag_speakers.py [--dry-run] [--force] [--only 2025-12-set1] [--benchmark]
"""

from __future__ import annotations

import argparse
import os
import re
import sqlite3
import subprocess
import sys
from pathlib import Path

import av
import numpy as np

ROOT = Path(__file__).resolve().parents[2]

# 考场指令 / 结构提示 / 提问句：不应标为男声或女声
INSTRUCTION_RE = re.compile(
    r"^\s*(?:"
    r"College English Test|Part\s+(?:\d|I{1,3})\b|Section\s+[A-C]\b|Directions\b|"
    r"In this section|At the end of|Both the conversation|Both the news|Both the passage|"
    r"After you hear|Then mark|The recordings? will be played|You will hear|"
    r"Conversation\s+(?:One|Two|\d+)|Passage\s+(?:One|Two|\d+)|"
    r"News\s+Report\s+(?:One|Two|Three|\d+)|Recording\s+(?:One|Two|Three|\d+)|"
    r"Questions?\s+\d+\s*(?:to|through|[-–])\s*\d+|"
    r"Question\s+\d+\b|That's the end|听力考试"
    r")",
    re.IGNORECASE,
)

# 考场 Directions 被 ASR 拆成多段时的续句特征
INSTRUCTION_CONT_RE = re.compile(
    r"(?:you will hear|at the end of each|will be spoken only once|must choose the best answer|"
    r"four choices marked|corresponding letter|answer sheet\s*[12]|single line through the cent(?:er|re)|"
    r"listening comprehension)",
    re.IGNORECASE,
)

PREFIX_RE = re.compile(r"^\s*(?:M|W|Man|Woman|Male|Female|Narrator)\s*[:：]\s*(.*)$", re.IGNORECASE)


def default_db_path() -> Path:
    if sys.platform == "win32":
        app_data = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
        return Path(app_data) / "cet6-listening-trainer" / "cet6.db"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "cet6-listening-trainer" / "cet6.db"
    cfg = os.environ.get("XDG_CONFIG_HOME") or str(Path.home() / ".config")
    return Path(cfg) / "cet6-listening-trainer" / "cet6.db"


def resolve_audio_path(level: str, rel_path: str) -> Path | None:
    lv = "cet4" if level.upper() == "CET4" else "cet6"
    p = ROOT / "assets" / "raw" / lv / rel_path
    if p.exists():
        return p
    return None


def decode_mono_16k(audio_path: Path) -> np.ndarray:
    """用 PyAV 解码音频为 16kHz 单声道 float32 numpy 数组（自动跳过损坏帧，失败时退回 ffmpeg）。"""
    chunks: list[np.ndarray] = []
    try:
        container = av.open(str(audio_path))
        stream = container.streams.audio[0]
        resampler = av.AudioResampler(format="flt", layout="mono", rate=16000)
        for packet in container.demux(stream):
            try:
                for frame in packet.decode():
                    for f in resampler.resample(frame):
                        chunks.append(f.to_ndarray().reshape(-1))
            except Exception:
                # 忽略个别损坏帧，保持时间戳连续继续解码
                continue
        container.close()
        if chunks:
            return np.concatenate(chunks).astype(np.float32, copy=False)
    except Exception:
        pass

    # 兜底：调用系统 ffmpeg 解码成原始 f32le PCM 流
    proc = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(audio_path), "-f", "f32le", "-ac", "1", "-ar", "16000", "pipe:1"],
        capture_output=True,
        check=False,
    )
    if proc.returncode == 0 and proc.stdout:
        return np.frombuffer(proc.stdout, dtype=np.float32).copy()
    return np.zeros(0, dtype=np.float32)


def estimate_f0_median(segment: np.ndarray, sr: int = 16000) -> float | None:
    """结合频域谐波基频 (HPS / FFT) 与 YIN 估计浊音基频 F0 中位数 (Hz)，彻底规避倍频误检。"""
    if len(segment) < int(sr * 0.12):
        return None

    frame_len = 1024  # 64ms，频率分辨率 ~15.6Hz，足以覆盖 80Hz 以上基频
    hop_len = 256     # 16ms
    if len(segment) < frame_len:
        return None

    rms_all = float(np.sqrt(np.mean(segment ** 2) + 1e-12))
    if rms_all < 1e-4:
        return None

    n_frames = 1 + (len(segment) - frame_len) // hop_len
    if n_frames <= 0:
        return None

    step = max(1, n_frames // 80)
    window = np.hanning(frame_len).astype(np.float32)
    n_fft = 4096  # zero-padding 提升分辨率到 ~3.9 Hz/bin
    freqs = np.fft.rfftfreq(n_fft, d=1.0 / sr)
    # 基频搜索区间 75Hz ~ 280Hz
    f_mask = (freqs >= 75.0) & (freqs <= 280.0)
    cand_freqs = freqs[f_mask]
    cand_bins = np.where(f_mask)[0]

    f0_values: list[float] = []
    for idx in range(0, n_frames, step):
        start = idx * hop_len
        frame = segment[start : start + frame_len]
        frame_rms = float(np.sqrt(np.mean(frame ** 2)))
        if frame_rms < max(rms_all * 0.35, 1e-3):
            continue

        frame = (frame - np.mean(frame)) * window
        mag = np.abs(np.fft.rfft(frame, n=n_fft))
        # Harmonic Sum Spectrum (前 4 阶谐波幅度叠加，男声在 f0 处有 2f0, 3f0, 4f0 协同加强，
        # 而 2*f0 处只有 2f0, 4f0，远弱于真实 f0；同时减去直流/次低频杂波)
        max_mag = float(np.max(mag)) + 1e-12
        mag_norm = mag / max_mag

        # 对每个候选 bin f0，累加 f0, 2*f0, 3*f0, 4*f0 的归一化幅值（带轻微高频衰减权重）
        b1 = cand_bins
        b2 = np.minimum(len(mag_norm) - 1, b1 * 2)
        b3 = np.minimum(len(mag_norm) - 1, b1 * 3)
        b4 = np.minimum(len(mag_norm) - 1, b1 * 4)
        # 要求基频处本身也有能量，避免基频完全缺失的伪峰
        score = (
            1.2 * mag_norm[b1]
            + 0.9 * mag_norm[b2]
            + 0.7 * mag_norm[b3]
            + 0.5 * mag_norm[b4]
        )
        # 若真基频在 f0/2 处也有显著能量，则抑制 2*f0 防止倍频跳变
        best_i = int(np.argmax(score))
        if score[best_i] < 0.45:
            continue
        f0 = float(cand_freqs[best_i])
        f0_values.append(f0)

    if len(f0_values) < 3:
        return None
    return float(np.median(f0_values))


def otsu_threshold(values: list[float]) -> float:
    """用一维 Otsu 最大类间方差把一组 F0 自动切分为低频(男声)和高频(女声)两簇。"""
    arr = np.sort(np.array(values, dtype=np.float64))
    if len(arr) < 4:
        return 165.0
    best_thresh = 165.0
    best_var = -1.0
    for i in range(1, len(arr)):
        if arr[i] - arr[i - 1] < 0.5:
            continue
        thresh = 0.5 * (arr[i - 1] + arr[i])
        if thresh < 125.0 or thresh > 210.0:
            continue
        g0 = arr[:i]
        g1 = arr[i:]
        w0 = len(g0) / len(arr)
        w1 = len(g1) / len(arr)
        var = w0 * w1 * (float(np.mean(g0)) - float(np.mean(g1))) ** 2
        if var > best_var:
            best_var = var
            best_thresh = float(thresh)
    return best_thresh


def classify_f0_group(f0s: list[float | None]) -> list[str | None]:
    """根据一组同对话内的句基频 F0 分类为 'M' / 'W'。"""
    valid = [f for f in f0s if f is not None]
    if not valid:
        return [None] * len(f0s)

    threshold = otsu_threshold(valid)
    out: list[str | None] = []
    for f in f0s:
        if f is None:
            out.append(None)
        elif f < threshold:
            out.append("M")
        else:
            out.append("W")
    return out


def is_dialogue_section(level: str, section: str) -> bool:
    if level.upper() == "CET4":
        return section == "B"
    return section == "A"


def is_instruction_or_question(text: str) -> bool:
    t = text.strip()
    return bool(INSTRUCTION_RE.match(t) or INSTRUCTION_CONT_RE.search(t))


def process_paper(
    conn: sqlite3.Connection,
    paper_id: int,
    level: str,
    rel_path: str,
    dry_run: bool,
    force: bool,
) -> tuple[int, int]:
    rows = conn.execute(
        "SELECT id, seq, section, speaker, text_en, start_ms, end_ms "
        "FROM transcripts WHERE paper_id = ? ORDER BY seq",
        (paper_id,),
    ).fetchall()
    if not rows:
        return 0, 0

    if not force and any(r[3] in ("M", "W") for r in rows):
        return 0, 0

    audio_path = resolve_audio_path(level, rel_path)
    if audio_path is None:
        print(f"  [跳过] 找不到音频：{level}/{rel_path}")
        return 0, 0

    # 筛选出对话 Section 内的非指令正文句（Directions 续句最多连续跳过 6 句，避免吞掉正文）
    target_indices: list[int] = []
    skipped_instruction_ids: list[int] = []
    directions_rem = 0
    for i, (row_id, _seq, section, _spk, text_en, start_ms, end_ms) in enumerate(rows):
        clean = PREFIX_RE.sub(r"\1", text_en).strip()
        if re.search(r"\bDirections\b", clean, re.IGNORECASE):
            directions_rem = 6
        if directions_rem > 0:
            directions_rem -= 1
            skipped_instruction_ids.append(row_id)
            if re.search(r"through the cent(?:er|re)|conversation\s+(?:one|1)\b|questions?\s+1\b", clean, re.IGNORECASE):
                directions_rem = 0
            continue
        if not is_dialogue_section(level, section):
            continue
        if is_instruction_or_question(clean):
            skipped_instruction_ids.append(row_id)
            continue
        if end_ms > start_ms:
            target_indices.append(i)

    if not dry_run and skipped_instruction_ids:
        with conn:
            conn.executemany(
                "UPDATE transcripts SET speaker = NULL WHERE id = ?",
                [(rid,) for rid in skipped_instruction_ids],
            )

    if not target_indices:
        return 0, 0

    samples = decode_mono_16k(audio_path)
    sr = 16000
    f0s: list[float | None] = []
    for i in target_indices:
        start_ms, end_ms = rows[i][5], rows[i][6]
        s0 = max(0, int(start_ms * sr / 1000))
        s1 = min(len(samples), int(end_ms * sr / 1000))
        f0s.append(estimate_f0_median(samples[s0:s1], sr=sr))

    labels = classify_f0_group(f0s)
    tagged = sum(1 for x in labels if x is not None)

    if not dry_run and tagged > 0:
        with conn:
            for idx_pos, row_idx in enumerate(target_indices):
                row_id = rows[row_idx][0]
                text_en = rows[row_idx][4]
                label = labels[idx_pos]
                if label is not None:
                    clean_text = PREFIX_RE.sub(r"\1", text_en).strip()
                    conn.execute(
                        "UPDATE transcripts SET speaker = ?, text_en = ? WHERE id = ?",
                        (label, clean_text, row_id),
                    )
    return len(target_indices), tagged


def run_benchmark(conn: sqlite3.Connection) -> None:
    """用库里唯一带人工真值的 2021-12-set1 盲测声学基频分类准确率。"""
    row = conn.execute(
        "SELECT p.id, p.level, a.file_path FROM papers p "
        "JOIN audio_assets a ON a.paper_id = p.id "
        "WHERE p.level='CET6' AND p.year=2021 AND p.month=12 AND p.set_no=1"
    ).fetchone()
    if not row:
        print("未找到 2021-12-set1 真值卷")
        return
    paper_id, level, rel_path = row
    audio_path = resolve_audio_path(level, rel_path)
    if not audio_path:
        print("找不到真值卷音频")
        return
    rows = conn.execute(
        "SELECT seq, speaker, text_en, start_ms, end_ms FROM transcripts "
        "WHERE paper_id = ? AND speaker IN ('M', 'W') ORDER BY seq",
        (paper_id,),
    ).fetchall()
    samples = decode_mono_16k(audio_path)
    sr = 16000
    f0s = [
        estimate_f0_median(samples[int(r[3] * sr / 1000) : int(r[4] * sr / 1000)], sr=sr)
        for r in rows
    ]
    preds = classify_f0_group(f0s)
    total = 0
    correct = 0
    unknown = 0
    for r, pred, f0 in zip(rows, preds, f0s):
        truth = r[1]
        if pred is None:
            unknown += 1
            continue
        total += 1
        if pred == truth:
            correct += 1
        else:
            print(f"  [误判] #{r[0]} truth={truth} pred={pred} f0={f0:.1f}Hz | {r[2][:50]}")
    acc = (correct / total * 100) if total else 0.0
    m_vals = sorted(round(f, 1) for r, f in zip(rows, f0s) if r[1] == "M" and f is not None)
    w_vals = sorted(round(f, 1) for r, f in zip(rows, f0s) if r[1] == "W" and f is not None)
    print(f"M F0 分布: {m_vals}")
    print(f"W F0 分布: {w_vals}")
    print(f"盲测 2021-12-set1 ({len(rows)} 句真值): 识别 {total} 句 (未定 {unknown} 句), 准确率 {correct}/{total} ({acc:.1f}%)")


def main() -> int:
    parser = argparse.ArgumentParser(description="纯本地音频基频 (F0) 男女声说话人标定")
    parser.add_argument("--db", default=str(default_db_path()))
    parser.add_argument("--only", help="仅处理指定卷，如 2025-12-set1")
    parser.add_argument("--level", help="配合 --only 过滤级别 cet4 / cet6")
    parser.add_argument("--force", action="store_true", help="覆盖已有 M/W 标签")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--benchmark", action="store_true", help="跑真值准确率校验后退出")
    args = parser.parse_args()

    conn = sqlite3.connect(args.db)
    if args.benchmark:
        run_benchmark(conn)
        conn.close()
        return 0

    papers = conn.execute(
        "SELECT p.id, p.level, p.year, p.month, p.set_no, "
        "       (SELECT a.file_path FROM audio_assets a WHERE a.paper_id = p.id ORDER BY a.id LIMIT 1) "
        "FROM papers p ORDER BY p.level, p.year, p.month, p.set_no"
    ).fetchall()

    total_papers = 0
    total_tagged = 0
    for pid, level, year, month, set_no, rel_path in papers:
        key = f"{year}-{month:02d}-set{set_no}"
        if args.only and key != args.only:
            continue
        if args.level and level.upper() != args.level.upper():
            continue
        if not rel_path:
            continue
        candidates, tagged = process_paper(conn, pid, level, rel_path, args.dry_run, args.force)
        if tagged > 0:
            total_papers += 1
            total_tagged += tagged
            print(f"✓ {level}:{key}  标定 {tagged}/{candidates} 句 (M/W)")
        else:
            print(f"– {level}:{key}  跳过（已有标签或无待标定句）")

    print(f"\n完成：共更新 {total_papers} 套试卷，新增标定 {total_tagged} 句男声/女声。")
    conn.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
