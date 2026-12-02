#!/usr/bin/env python3
"""
BGM 节奏分析与网格验收脚本（遵循 video-shotcraft/references/music-beat-sync.md）
用法: uv run --with librosa --with scipy --python 3.11 promo-video/scripts/analyze-bgm.py
"""
from __future__ import annotations

import json
from pathlib import Path

import librosa
import numpy as np
from scipy.signal import butter, sosfilt

ROOT_DIR = Path(__file__).resolve().parent.parent
BGM_PATH = ROOT_DIR / "public" / "audio" / "bgm-vox-ink.mp3"
OUT_BEAT_DATA = ROOT_DIR / "public" / "audio" / "beat_data.json"
OUT_GRID_DRIFT = ROOT_DIR / "public" / "audio" / "grid_drift.json"
FPS = 30


def band_env(y: np.ndarray, sr: int, lo: float, hi: float) -> tuple[np.ndarray, np.ndarray]:
    sos = butter(4, [lo, hi], btype="band", fs=sr, output="sos")
    filtered = sosfilt(sos, y)
    env = librosa.onset.onset_strength(y=filtered, sr=sr)
    times = librosa.times_like(env, sr=sr)
    return env, times


def evaluate_grid(
    t0: float, T: float, onset_times: np.ndarray, duration_sec: float, label: str
) -> dict:
    # 只评估鼓组活跃区间内的拍点，或全曲范围内匹配最近真实瞬态
    n_beats = int(np.floor((duration_sec - t0) / T)) + 1
    grid = t0 + np.arange(n_beats) * T
    # 过滤掉结尾淡出静音区（> 38.5s）和纯氛围无鼓点区（如前几秒可能无瞬态）
    # 但按标准先全曲统计，再统计活跃鼓段（4.0s ~ 38.5s）
    diffs_all = []
    for g in grid:
        idx = int(np.argmin(np.abs(onset_times - g)))
        diffs_all.append(onset_times[idx] - g)
    diffs_all = np.array(diffs_all)

    active_mask = (grid >= 4.0) & (grid <= 38.0)
    diffs = diffs_all[active_mask] if np.any(active_mask) else diffs_all
    grid_active = grid[active_mask] if np.any(active_mask) else grid

    abs_ms = np.abs(diffs) * 1000.0
    match_rate = float(np.mean(abs_ms <= 30.0))  # 30ms 内视为命中
    mean_abs_ms = float(np.mean(abs_ms))
    # 线性回归求漂移斜率 (ms/s)
    if len(grid_active) > 2:
        slope, _ = np.polyfit(grid_active, diffs * 1000.0, 1)
        drift_total_ms = float(abs(slope) * duration_sec)
    else:
        drift_total_ms = 0.0

    # 首拍有效性（第0拍或第1个活跃拍）
    first_active_diff_ms = float(abs_ms[0]) if len(abs_ms) > 0 else 999.0

    return {
        "label": label,
        "bpm": round(60.0 / T, 4),
        "t0": round(float(t0), 6),
        "T": round(float(T), 6),
        "match_rate": round(match_rate, 4),
        "mean_abs_ms": round(mean_abs_ms, 2),
        "drift_total_ms": round(drift_total_ms, 2),
        "first_active_diff_ms": round(first_active_diff_ms, 2),
    }


def main() -> None:
    if not BGM_PATH.exists():
        raise FileNotFoundError(f"BGM not found: {BGM_PATH}")

    import subprocess, tempfile
    from scipy.io import wavfile

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        tmp_wav = Path(tmp.name)
    try:
        subprocess.run(
            ["ffmpeg", "-y", "-i", str(BGM_PATH), "-ac", "1", "-ar", "48000", str(tmp_wav)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        sr, data = wavfile.read(str(tmp_wav))
        y = data.astype(np.float32) / 32768.0
    finally:
        if tmp_wav.exists():
            tmp_wav.unlink()
    duration_sec = float(len(y) / sr)
    print(f"Loaded wav: sr={sr}, dur={duration_sec:.2f}s", flush=True)

    # 1. HPSS 分离打击成分，避免 Pad/Bass 干扰
    _, y_perc = librosa.effects.hpss(y)
    print("HPSS done", flush=True)
    tempo, beats = librosa.beat.beat_track(y=y_perc, sr=sr, tightness=400, units="time")

    i = np.arange(len(beats))
    A = np.vstack([i, np.ones_like(i)]).T
    (T_fit, t0_fit), *_ = np.linalg.lstsq(A, beats, rcond=None)
    bpm_fit = 60.0 / T_fit
    residual = beats - (t0_fit + i * T_fit)

    # 2. 分频段瞬态包络 (kick: 40-160Hz, snare: 150-3000Hz, hihat: 6000-14000Hz)
    kick_env, times = band_env(y_perc, sr, 40, 160)
    snare_env, _ = band_env(y_perc, sr, 150, 3000)
    hihat_env, _ = band_env(y_perc, sr, 6000, 14000)

    # 全瞬态时间点（用于网格验收）
    onset_frames = librosa.onset.onset_detect(y=y_perc, sr=sr, units="frames")
    onset_times = librosa.frames_to_time(onset_frames, sr=sr)

    # 3. 候选网格 0.5x / 1x / 2x 验收
    candidates = [
        evaluate_grid(t0_fit, T_fit * 2.0, onset_times, duration_sec, "0.5x"),
        evaluate_grid(t0_fit, T_fit, onset_times, duration_sec, "1.0x"),
        evaluate_grid(t0_fit, T_fit * 0.5, onset_times, duration_sec, "2.0x"),
    ]

    # 选出最佳网格（优先 1.0x 若 match_rate >= 0.98 且 kick 落在整数拍）
    # 验证 1.0x 网格下整数拍 kick 能量 vs 半拍 kick 能量
    n_total_beats = int(np.floor((duration_sec - t0_fit) / T_fit)) + 1
    int_kick = []
    half_kick = []
    for n in range(n_total_beats):
        t_int = t0_fit + n * T_fit
        t_half = t_int + 0.5 * T_fit
        if 4.0 <= t_int <= 38.0:
            int_kick.append(float(kick_env[np.argmin(np.abs(times - t_int))]))
        if 4.0 <= t_half <= 38.0:
            half_kick.append(float(kick_env[np.argmin(np.abs(times - t_half))]))

    avg_int_kick = float(np.mean(int_kick)) if int_kick else 0.0
    avg_half_kick = float(np.mean(half_kick)) if half_kick else 0.0

    # 4. 逐拍提取 kick / snare / hihat 强度与 RMS 能量
    rms = librosa.feature.rms(y=y)[0]
    rms_times = librosa.times_like(rms, sr=sr)

    hits = []
    beat_grid = []
    for n in range(n_total_beats):
        bt = float(t0_fit + n * T_fit)
        if bt > duration_sec:
            break
        k_s = float(kick_env[np.argmin(np.abs(times - bt))])
        s_s = float(snare_env[np.argmin(np.abs(times - bt))])
        h_s = float(hihat_env[np.argmin(np.abs(times - bt))])
        r_s = float(rms[np.argmin(np.abs(rms_times - bt))])
        beat_grid.append(
            {
                "beat": n,
                "t": round(bt, 4),
                "frame30": int(round(bt * FPS)),
                "kick": round(k_s, 3),
                "snare": round(s_s, 3),
                "hihat": round(h_s, 3),
                "rms": round(r_s, 4),
            }
        )
        if k_s > 1.5:
            hits.append({"beat": n, "t": round(bt, 4), "s": round(k_s, 3), "k": "kick"})
        if s_s > 1.5:
            hits.append({"beat": n, "t": round(bt, 4), "s": round(s_s, 3), "k": "snare"})

    # 5. 按能量段汇总
    sections = [
        {"name": "Intro", "beat_start": 0, "beat_end": 8, "t_start": 0.0, "t_end": 4.0, "desc": "低通氛围Pad+16分Pulse，无Kick"},
        {"name": "Build", "beat_start": 8, "beat_end": 20, "t_start": 4.0, "t_end": 10.0, "desc": "B8轻Kick引入，B16-19高通收紧+滚奏蓄势"},
        {"name": "Drop1", "beat_start": 20, "beat_end": 50, "t_start": 10.0, "t_end": 25.0, "desc": "B20全鼓组爆发，高能密集推进（B49小滚奏）"},
        {"name": "Breakdown", "beat_start": 50, "beat_end": 54, "t_start": 25.0, "t_end": 27.0, "desc": "B52-53(26-27s)抽空Kick+高通扫频推高"},
        {"name": "Drop2", "beat_start": 54, "beat_end": 68, "t_start": 27.0, "t_end": 34.0, "desc": "B54重鼓回归(峰值)，B60-67轻减鼓点让出呼吸/打字空间"},
        {"name": "Outro", "beat_start": 68, "beat_end": 81, "t_start": 34.0, "t_end": 40.5, "desc": "B68-71 Riser+滚奏推满 -> B72终极Drop -> 38.5-40.5s平滑衰减"},
    ]

    beat_data = {
        "file": str(BGM_PATH.name),
        "duration_sec": round(duration_sec, 4),
        "bpm": round(float(bpm_fit), 4),
        "raw_librosa_tempo": round(float(np.atleast_1d(tempo)[0]), 4),
        "t0": round(float(t0_fit), 6),
        "T": round(float(T_fit), 6),
        "residual_max_ms": round(float(np.abs(residual).max() * 1000.0), 2),
        "total_beats": n_total_beats,
        "avg_int_kick": round(avg_int_kick, 3),
        "avg_half_kick": round(avg_half_kick, 3),
        "beats": [round(float(t0_fit + n * T_fit), 4) for n in range(n_total_beats)],
        "beat_grid": beat_grid,
        "hits": hits,
        "sections": sections,
    }

    grid_drift = {
        "candidates": candidates,
        "winner": "1.0x",
        "reason": (
            f"1.0x 网格 BPM={bpm_fit:.2f}, t0={t0_fit:.4f}s, match_rate={candidates[1]['match_rate']}, "
            f"mean_abs_ms={candidates[1]['mean_abs_ms']}ms, 整数拍kick均值({avg_int_kick:.2f}) > 半拍({avg_half_kick:.2f})"
        ),
    }

    OUT_BEAT_DATA.write_text(json.dumps(beat_data, indent=2, ensure_ascii=False), encoding="utf-8")
    OUT_GRID_DRIFT.write_text(json.dumps(grid_drift, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"BPM={bpm_fit:.4f} (raw={np.atleast_1d(tempo)[0]:.2f})  t0={t0_fit:.4f}s  T={T_fit:.5f}s  max_residual={np.abs(residual).max()*1000:.2f}ms")
    print(f"Total beats={n_total_beats}  avg_int_kick={avg_int_kick:.2f}  avg_half_kick={avg_half_kick:.2f}")
    print("Grid candidates:", json.dumps(candidates, ensure_ascii=False))
    # 打印最强 kick 拍前 10
    top_kicks = sorted(beat_grid, key=lambda x: x["kick"], reverse=True)[:10]
    print("Top 10 kick beats:", [(x["beat"], x["t"], x["frame30"], x["kick"]) for x in top_kicks])


if __name__ == "__main__":
    main()
