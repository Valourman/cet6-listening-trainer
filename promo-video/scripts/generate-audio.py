#!/usr/bin/env python3
"""
声墨四六级（Vox & Ink）宣传片音频合成引擎
- 120 BPM Tech-House / Cinematic Pulse BGM (40.5s, 48kHz stereo, 192kbps MP3)
- 11 个电影级 Foley/SFX 资产 (48kHz stereo, 192kbps MP3)
- 自动测量每个 MP3 解码后的攻击峰偏移（attack peak offset in frames @30fps）
- 无 8-bit/游戏 bleep/卡通弹跳音色，全部真实声学/电影级包络，严格限幅 <= -0.8 dBFS
"""

from __future__ import annotations

import json
import math
import os
import subprocess
import tempfile
import wave
from pathlib import Path
from typing import Callable

import numpy as np

SR = 48000
FPS = 30
BPM = 120
BEAT_SEC = 60.0 / BPM  # 0.5s per beat = 15 frames @ 30fps

ROOT_DIR = Path(__file__).resolve().parent.parent
AUDIO_DIR = ROOT_DIR / "public" / "audio"
SFX_DIR = AUDIO_DIR / "sfx"
META_PATH = AUDIO_DIR / "audio-metrics.json"


# ---------------------------------------------------------------------------
# 基础 DSP 工具（纯 NumPy 实现，零第三方 DSP 依赖）
# ---------------------------------------------------------------------------

def ensure_stereo(x: np.ndarray) -> np.ndarray:
    """将单声道转为 (N, 2) 立体声，或校验立体声形状。"""
    if x.ndim == 1:
        return np.stack([x, x], axis=1)
    return x


def pan_stereo(mono: np.ndarray, pan: float = 0.0) -> np.ndarray:
    """等功率声像定位，pan in [-1.0, 1.0]。"""
    pan = max(-1.0, min(1.0, pan))
    angle = (pan + 1.0) * math.pi * 0.25
    return np.stack([mono * math.cos(angle), mono * math.sin(angle)], axis=1)


def soft_clip(x: np.ndarray, drive: float = 1.0) -> np.ndarray:
    """温和模拟磁带软饱和，无硬削波毛刺。"""
    if drive == 1.0:
        return np.tanh(x)
    return np.tanh(x * drive) / math.tanh(drive)


def biquad_filter(
    x: np.ndarray,
    ftype: str,
    cutoff: float,
    q: float = 0.707,
    sr: int = SR,
) -> np.ndarray:
    """二阶 IIR 双二阶滤波器（支持 lowpass / highpass / bandpass）。"""
    cutoff = max(20.0, min(sr * 0.45, cutoff))
    w0 = 2.0 * math.pi * cutoff / sr
    cos_w0 = math.cos(w0)
    sin_w0 = math.sin(w0)
    alpha = sin_w0 / (2.0 * max(0.1, q))

    if ftype == "lowpass":
        b0 = (1.0 - cos_w0) * 0.5
        b1 = 1.0 - cos_w0
        b2 = (1.0 - cos_w0) * 0.5
    elif ftype == "highpass":
        b0 = (1.0 + cos_w0) * 0.5
        b1 = -(1.0 + cos_w0)
        b2 = (1.0 + cos_w0) * 0.5
    elif ftype == "bandpass":
        b0 = alpha
        b1 = 0.0
        b2 = -alpha
    else:
        raise ValueError(f"Unsupported filter type: {ftype}")

    a0 = 1.0 + alpha
    a1 = -2.0 * cos_w0
    a2 = 1.0 - alpha

    b0 /= a0
    b1 /= a0
    b2 /= a0
    a1 /= a0
    a2 /= a0

    def _run_1d(sig: np.ndarray) -> np.ndarray:
        y = np.empty_like(sig, dtype=np.float64)
        z1 = 0.0
        z2 = 0.0
        for i in range(len(sig)):
            xi = float(sig[i])
            yi = b0 * xi + z1
            z1 = b1 * xi - a1 * yi + z2
            z2 = b2 * xi - a2 * yi
            y[i] = yi
        return y

    if x.ndim == 1:
        return _run_1d(x)
    out = np.empty_like(x, dtype=np.float64)
    for ch in range(x.shape[1]):
        out[:, ch] = _run_1d(x[:, ch])
    return out


def dynamic_svf_filter(
    x: np.ndarray,
    cutoff_arr: np.ndarray,
    q: float = 1.0,
    mode: str = "lowpass",
    sr: int = SR,
) -> np.ndarray:
    """时变状态变量滤波器（SVF），用于自然扫频（sweep / riser / 滤波开合）。"""
    n = len(x)
    stereo = ensure_stereo(x).astype(np.float64)
    out = np.zeros_like(stereo)
    damp = 1.0 / max(0.3, q)
    # 逐采样步进（仅在毫秒级或降采样包络下运行非常高效）
    f_arr = 2.0 * np.sin(np.pi * np.clip(cutoff_arr, 25.0, sr * 0.24) / sr)

    for ch in range(2):
        low = 0.0
        band = 0.0
        sig = stereo[:, ch]
        och = out[:, ch]
        for i in range(n):
            f = float(f_arr[i])
            low = low + f * band
            high = float(sig[i]) - low - damp * band
            band = f * high + band
            if mode == "lowpass":
                och[i] = low
            elif mode == "bandpass":
                och[i] = band
            else:
                och[i] = high
    return out


def pink_noise(n: int, rng: np.random.Generator) -> np.ndarray:
    """使用频域 1/sqrt(f) 加权生成自然粉红噪声。"""
    white = rng.standard_normal(n)
    spec = np.fft.rfft(white)
    freqs = np.fft.rfftfreq(n, d=1.0 / SR)
    scale = np.ones_like(freqs)
    mask = freqs > 20.0
    scale[mask] = 1.0 / np.sqrt(freqs[mask] / 100.0)
    scale[~mask] = 0.0
    pink = np.fft.irfft(spec * scale, n=n)
    peak = np.max(np.abs(pink))
    if peak > 1e-9:
        pink /= peak
    return pink


def add_stereo_room(
    x: np.ndarray,
    wet: float = 0.22,
    rt60: float = 0.75,
    pre_delay_ms: float = 12.0,
    lpf_hz: float = 4800.0,
) -> np.ndarray:
    """基于早反射 + 立体声指数衰减丝绒尾音的自然空间混响（无金属感）。"""
    stereo = ensure_stereo(x).astype(np.float64)
    n = len(stereo)
    ir_len = int((rt60 + pre_delay_ms / 1000.0) * SR)
    rng = np.random.default_rng(20261128)
    t_ir = np.arange(ir_len) / SR
    decay = np.exp(-6.91 * t_ir / max(0.08, rt60))

    ir_l = rng.standard_normal(ir_len) * decay
    ir_r = rng.standard_normal(ir_len) * decay

    # 注入清晰早反射
    pre = int(pre_delay_ms * SR / 1000.0)
    early_taps_l = [(pre, 0.75), (pre + int(0.011 * SR), 0.55), (pre + int(0.023 * SR), 0.35)]
    early_taps_r = [(pre + int(0.004 * SR), 0.72), (pre + int(0.017 * SR), 0.50), (pre + int(0.029 * SR), 0.32)]
    for idx, amp in early_taps_l:
        if idx < ir_len:
            ir_l[idx] += amp * 4.0
    for idx, amp in early_taps_r:
        if idx < ir_len:
            ir_r[idx] += amp * 4.0

    # 对混响脉冲响应做高频柔化（空气吸收）
    ir = np.stack([ir_l, ir_r], axis=1)
    ir = biquad_filter(ir, "lowpass", lpf_hz, 0.707)
    ir = biquad_filter(ir, "highpass", 90.0, 0.707)
    # 能量归一化
    ir /= max(1e-6, math.sqrt(float(np.sum(ir[:, 0] ** 2))))

    # FFT 快速卷积
    fft_len = 1 << (n + ir_len - 1).bit_length()
    wet_sig = np.zeros((n, 2), dtype=np.float64)
    for ch in range(2):
        conv = np.fft.irfft(np.fft.rfft(stereo[:, ch], fft_len) * np.fft.rfft(ir[:, ch], fft_len), fft_len)
        wet_sig[:, ch] = conv[:n]

    return stereo * (1.0 - wet * 0.35) + wet_sig * wet


def normalize_peak(x: np.ndarray, target_db: float = -1.0) -> np.ndarray:
    """峰值归一化到指定 dBFS（默认 -1.0 dB，确保 <= -0.5 dB 无削波）。"""
    peak = float(np.max(np.abs(x)))
    if peak < 1e-9:
        return x
    target_lin = 10.0 ** (target_db / 20.0)
    return x * (target_lin / peak)


def fade_edges(x: np.ndarray, fade_in_ms: float = 3.0, fade_out_ms: float = 12.0) -> np.ndarray:
    """首尾微淡入/淡出防直流喀哒声。"""
    y = x.copy()
    n = len(y)
    fi = min(n // 2, int(fade_in_ms * SR / 1000.0))
    fo = min(n // 2, int(fade_out_ms * SR / 1000.0))
    if fi > 1:
        env = 0.5 * (1.0 - np.cos(np.pi * np.arange(fi) / fi))
        y[:fi] *= env[:, None] if y.ndim == 2 else env
    if fo > 1:
        env = 0.5 * (1.0 + np.cos(np.pi * np.arange(fo) / fo))
        y[-fo:] *= env[:, None] if y.ndim == 2 else env
    return y


def export_mp3(audio: np.ndarray, out_path: Path, target_db: float = -1.0) -> None:
    """写入临时 24-bit/16-bit WAV 并使用 ffmpeg 编码为 48kHz 立体声 192kbps MP3。"""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    stereo = ensure_stereo(audio)
    stereo = normalize_peak(stereo, target_db=target_db)
    stereo = np.clip(stereo, -0.99, 0.99)
    pcm16 = (stereo * 32767.0).astype(np.int16)

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        tmp_wav = Path(tmp.name)

    try:
        with wave.open(str(tmp_wav), "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(SR)
            wf.writeframes(pcm16.tobytes())

        cmd = [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(tmp_wav),
            "-ar",
            str(SR),
            "-ac",
            "2",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "192k",
            str(out_path),
        ]
        subprocess.run(cmd, check=True)
    finally:
        if tmp_wav.exists():
            tmp_wav.unlink()


# ---------------------------------------------------------------------------
# BGM 合成：120 BPM Tech-House / Cinematic Pulse (40.5s)
# ---------------------------------------------------------------------------

def synth_kick(duration: float = 0.36) -> np.ndarray:
    """Punchy Tech-House 底鼓：快速指数频率扫描 + 紧致低音体量 + 空气感敲击瞬态。"""
    n = int(duration * SR)
    t = np.arange(n) / SR
    # 频率从 145Hz 快速跌落到 48Hz
    f_t = 48.0 + 98.0 * np.exp(-t / 0.024)
    phase = 2.0 * np.pi * np.cumsum(f_t) / SR
    body = np.sin(phase) * np.exp(-t / 0.145)
    # 柔和次谐波厚度
    sub = np.sin(0.5 * phase) * np.exp(-t / 0.18) * 0.22
    # 极短机械皮革敲击瞬态（非高频刺耳 click）
    rng = np.random.default_rng(101)
    click_noise = biquad_filter(rng.standard_normal(n), "bandpass", 1600.0, 1.2)
    click = click_noise * np.exp(-t / 0.0045) * 0.25
    kick = soft_clip(body + sub + click, drive=1.45)
    # 去除 28Hz 以下次声隆隆声
    kick = biquad_filter(kick, "highpass", 30.0, 0.707)
    return fade_edges(kick, fade_in_ms=0.8, fade_out_ms=12.0)


def synth_clap(rng: np.random.Generator) -> np.ndarray:
    """紧凑电影感 Studio Clap / Rim 复合层。"""
    dur = 0.26
    n = int(dur * SR)
    t = np.arange(n) / SR
    noise = pink_noise(n, rng)
    # 三连微延迟击掌包络 + 尾音
    env = (
        np.exp(-np.maximum(0.0, t - 0.000) / 0.006) * 0.65
        + np.exp(-np.maximum(0.0, t - 0.011) / 0.006) * 0.75
        + np.exp(-np.maximum(0.0, t - 0.022) / 0.055) * 0.85
    )
    clap_mid = biquad_filter(noise * env, "bandpass", 1350.0, 1.1)
    clap_air = biquad_filter(noise * env, "highpass", 2800.0, 0.8) * 0.45
    # 木质 Rim 核心
    rim = np.sin(2.0 * np.pi * 240.0 * t) * np.exp(-t / 0.015) * 0.42
    mono = soft_clip(clap_mid + clap_air + rim, drive=1.2)
    st = add_stereo_room(pan_stereo(mono, 0.05), wet=0.28, rt60=0.45, lpf_hz=5500.0)
    return fade_edges(st, fade_in_ms=0.5, fade_out_ms=15.0)


def synth_hihat(open_hat: bool, rng: np.random.Generator) -> np.ndarray:
    """真实金属镲片质感（带不和谐金属泛音 + 高通空气摩擦）。"""
    dur = 0.28 if open_hat else 0.075
    n = int(dur * SR)
    t = np.arange(n) / SR
    tau = 0.085 if open_hat else 0.016
    env = np.exp(-t / tau)
    # 模拟镲片非整数倍频金属泛音群 + 过滤噪声
    freqs = [3120.0, 4490.0, 5810.0, 7420.0, 9160.0]
    metal = np.zeros(n)
    for f in freqs:
        metal += np.sin(2.0 * np.pi * f * t + rng.uniform(0, 6.28)) * 0.16
    hiss = biquad_filter(rng.standard_normal(n), "highpass", 6800.0, 0.75) * 0.85
    raw = biquad_filter((metal * 0.35 + hiss * 0.75) * env, "highpass", 5200.0, 0.707)
    pan = 0.16 if not open_hat else -0.18
    return fade_edges(pan_stereo(raw, pan), fade_in_ms=0.5, fade_out_ms=8.0)


def synth_snare_roll_hit(rng: np.random.Generator) -> np.ndarray:
    """蓄势军鼓滚奏单音。"""
    dur = 0.14
    n = int(dur * SR)
    t = np.arange(n) / SR
    body = np.sin(2.0 * np.pi * (195.0 + 70.0 * np.exp(-t / 0.012)) * t) * np.exp(-t / 0.032)
    wires = biquad_filter(pink_noise(n, rng), "bandpass", 2400.0, 0.9) * np.exp(-t / 0.045)
    return fade_edges(pan_stereo(body * 0.5 + wires * 0.6, -0.05), fade_in_ms=0.5, fade_out_ms=8.0)


def build_bgm() -> np.ndarray:
    """
    合成 40.5s 120 BPM Tech-House / Cinematic Pulse BGM。
    关键分段对齐 1200f @30fps:
      - S1 (0-4s / B0-8): 低通氛围 Pad + 柔和 16 分 Pulse
      - S2 (4-8s / B8-16): 轻 Filtered Kick + Closed Hi-hat + 柔和 Bass
      - S3 (8-10s / B16-20): Filter 收紧蓄势 + 滚奏
      - f300 (10.0s / B20): 冲击#1 Drop 全鼓组爆发
      - S4-S6 (13-25s / B26-50): 强劲推进，f720-750 小滚奏
      - S7 (26-27s / B52-54, f780-810): 滤波抽空推高
      - f810 (27.0s / B54): 冲击#2「710 分冲击」重鼓回归
      - S8 (30-34s / B60-68): 轻减鼓点让出打字空间
      - S9 (34-36s / B68-72, f1020-1080): 扫频 Riser + 滚奏推满
      - f1080 (36.0s / B72): 冲击#3「发布会合影定格」终极 Drop
      - 38.5-40.5s: 鼓组退场，和弦平滑衰减
    """
    total_sec = 40.5
    n_total = int(total_sec * SR)
    t = np.arange(n_total) / SR
    rng = np.random.default_rng(4242)

    # 1. 和声进行（每 2 小节 = 4.0s 换一次和弦，营造深沉精致发布会氛围）
    # Am9 -> Fmaj7 -> Dm9 -> Esus4/E -> Am9 -> Fmaj7 -> Dm9 -> Em7 -> Am9 -> Am(add9)
    chords = [
        (55.00, [220.00, 261.63, 329.63, 493.88]),  # A1 bass + Am9
        (43.65, [174.61, 261.63, 329.63, 440.00]),  # F1 bass + Fmaj7
        (36.71, [146.83, 220.00, 261.63, 329.63]),  # D1 bass + Dm9
        (41.20, [164.81, 246.94, 293.66, 392.00]),  # E1 bass + Em7
    ]

    pad_sig = np.zeros((n_total, 2), dtype=np.float64)
    bass_sig = np.zeros(n_total, dtype=np.float64)
    arp_sig = np.zeros((n_total, 2), dtype=np.float64)

    # 4.0s 一组和弦，生成平滑 Pad + Bass + 16分 Pulse
    bar_4s = 4.0
    for idx in range(11):
        t0 = idx * bar_4s
        t1 = min(total_sec, (idx + 1) * bar_4s)
        i0 = int(t0 * SR)
        i1 = int(t1 * SR)
        if i0 >= i1:
            break
        seg_t = t[i0:i1] - t0
        seg_len = i1 - i0
        bass_f, notes = chords[idx % len(chords)]

        # 宽广失谐模拟 Pad
        pad_l = np.zeros(seg_len)
        pad_r = np.zeros(seg_len)
        for ni, nf in enumerate(notes):
            detune = 1.0 + (ni - 1.5) * 0.0018
            pad_l += np.sin(2.0 * np.pi * nf * detune * seg_t) * 0.22
            pad_l += np.sin(2.0 * np.pi * nf * 2.0 * detune * seg_t) * 0.05
            pad_r += np.sin(2.0 * np.pi * nf / detune * seg_t + 0.4) * 0.22
            pad_r += np.sin(2.0 * np.pi * nf * 2.0 / detune * seg_t + 0.4) * 0.05

        # 跨段边缘微平滑防相位跳变
        win = np.ones(seg_len)
        fade_n = min(seg_len // 4, int(0.08 * SR))
        if fade_n > 1:
            win[:fade_n] = np.linspace(0.0, 1.0, fade_n)
            win[-fade_n:] = np.linspace(1.0, 0.0, fade_n)
        pad_sig[i0:i1, 0] += pad_l * win
        pad_sig[i0:i1, 1] += pad_r * win

        # 切分 Tech-House Bassline（每拍切分 16 分音符律动）
        step_sec = BEAT_SEC / 4.0  # 0.125s
        pattern = [0.0, 0.75, 0.4, 0.95, 0.0, 0.75, 0.85, 0.35] * 4
        for step_idx, vel in enumerate(pattern):
            st_t = t0 + step_idx * step_sec
            if st_t >= t1 or vel <= 0.01:
                continue
            si0 = int(st_t * SR)
            si1 = min(n_total, si0 + int(0.16 * SR))
            lt = np.arange(si1 - si0) / SR
            # 偶发八度跳动增加律动感
            f_note = bass_f * (2.0 if (step_idx % 8 == 6) else 1.0)
            tone = (
                np.sin(2.0 * np.pi * f_note * lt) * 0.82
                + np.sin(2.0 * np.pi * f_note * 2.0 * lt) * 0.26
                + np.sin(2.0 * np.pi * f_note * 3.0 * lt) * 0.09
            )
            env = (1.0 - np.exp(-lt / 0.005)) * np.exp(-lt / 0.075)
            bass_sig[si0:si1] += tone * env * vel

        # 16 分音符柔和模拟滤波 Pulse（增加电影感推进力）
        for step_idx in range(32):
            st_t = t0 + step_idx * step_sec
            if st_t >= t1:
                break
            si0 = int(st_t * SR)
            si1 = min(n_total, si0 + int(0.11 * SR))
            lt = np.arange(si1 - si0) / SR
            nf = notes[step_idx % len(notes)]
            # 极柔和微泛音 Pluck，绝非刺耳方波
            pluck = (
                np.sin(2.0 * np.pi * nf * lt) * 0.75
                + np.sin(2.0 * np.pi * nf * 2.0 * lt) * 0.18 * np.exp(-lt / 0.025)
            )
            env = (1.0 - np.exp(-lt / 0.004)) * np.exp(-lt / 0.048)
            accent = 1.0 if step_idx % 4 == 0 else (0.65 if step_idx % 2 == 0 else 0.38)
            pan = -0.25 if step_idx % 2 == 0 else 0.25
            arp_sig[si0:si1] += pan_stereo(pluck * env * accent, pan)

    # Pad 动态低通扫频：随 9 个镜头开合
    pad_cutoff = np.interp(
        t,
        [0.0, 4.0, 9.5, 10.0, 25.0, 26.0, 27.0, 30.0, 34.0, 36.0, 38.5, 40.5],
        [450.0, 750.0, 1200.0, 2200.0, 2000.0, 2900.0, 2400.0, 1600.0, 2200.0, 3400.0, 1400.0, 420.0],
    )
    pad_filtered = dynamic_svf_filter(pad_sig, pad_cutoff, q=0.85, mode="lowpass")

    # 2. 鼓组渲染（Kick / Clap / Closed Hat / Open Hat / Snare Roll）
    kick_sample = synth_kick()
    clap_sample = synth_clap(rng)
    ch_sample = synth_hihat(False, rng)
    oh_sample = synth_hihat(True, rng)
    snare_sample = synth_snare_roll_hit(rng)

    drums_sig = np.zeros((n_total, 2), dtype=np.float64)
    kick_env_duck = np.ones(n_total, dtype=np.float64)

    def place_hit(buf: np.ndarray, sample: np.ndarray, time_s: float, gain: float) -> None:
        i0 = int(round(time_s * SR))
        if i0 >= len(buf) or gain <= 0.001:
            return
        st_s = ensure_stereo(sample)
        i1 = min(len(buf), i0 + len(st_s))
        buf[i0:i1] += st_s[: i1 - i0] * gain

    def apply_duck(time_s: float, strength: float = 0.62) -> None:
        i0 = int(round(time_s * SR))
        if i0 >= n_total:
            return
        d_len = min(n_total - i0, int(0.24 * SR))
        lt = np.arange(d_len) / SR
        duck_curve = 1.0 - strength * np.exp(-lt / 0.075)
        kick_env_duck[i0 : i0 + d_len] = np.minimum(kick_env_duck[i0 : i0 + d_len], duck_curve)

    # 81 拍时间网格（B0..B80）
    for beat in range(81):
        bt = beat * BEAT_SEC
        if bt >= 38.5:
            continue

        # 判断各段落的鼓组强度（严格对照镜头时间轴）
        # S1 (0-4s, B0-7): 无 Kick，仅氛围铺垫
        # S2 (4-8s, B8-15): 轻盈滤波 Kick + 轻 Closed Hat
        # S3 pre-drop (8-10s, B16-19): 收紧鼓点，B18-19 蓄势
        # S3 Drop (10-13s, B20-25): 全鼓组爆发
        # S4-S6 (13-25s, B26-49): 强劲稳定推进
        # S7 pre-impact (25-27s, B50-53): B52-53 (26-27s, f780-810) 抽空 Kick!
        # S7 Drop2 (27-30s, B54-59): f810 重鼓爆发
        # S8 (30-34s, B60-67): 克制鼓点给打字让路
        # S9 Riser (34-36s, B68-71): f1020-1080 蓄势扫频+军鼓滚奏
        # S9 Finale (36-38.5s, B72-76): f1080 终极爆发，38.5s 后平滑收尾

        has_kick = (
            (8 <= beat <= 18)
            or (20 <= beat <= 51)
            or (54 <= beat <= 69)
            or (72 <= beat <= 76)
        )
        kick_gain = 0.0
        if 8 <= beat <= 18:
            kick_gain = 0.48
        elif 20 <= beat <= 51:
            kick_gain = 0.92
        elif 54 <= beat <= 59:
            kick_gain = 0.95
        elif 60 <= beat <= 67:
            kick_gain = 0.62
        elif 68 <= beat <= 69:
            kick_gain = 0.72
        elif 72 <= beat <= 76:
            kick_gain = 1.00

        if has_kick:
            place_hit(drums_sig, kick_sample, bt, kick_gain)
            apply_duck(bt, strength=0.65 if kick_gain > 0.7 else 0.35)

        # Clap on beats 2 & 4 (odd beats) during active drops
        if beat % 2 == 1 and ((20 <= beat <= 51) or (54 <= beat <= 67) or (72 <= beat <= 76)):
            clap_g = 0.50 if (60 <= beat <= 67) else 0.72
            place_hit(drums_sig, clap_sample, bt, clap_g)

        # 16分 Closed Hi-hat + off-beat Open Hi-hat
        if beat >= 8:
            hat_scale = (
                0.35 if beat < 16
                else (0.80 if 20 <= beat <= 51 else (0.30 if 52 <= beat <= 53 else (0.85 if 54 <= beat <= 59 else (0.42 if 60 <= beat <= 67 else (0.70 if beat < 72 else 0.92)))))
            )
            for sub in range(4):
                ht = bt + sub * (BEAT_SEC / 4.0)
                if ht >= 38.5:
                    break
                if sub == 2 and ((20 <= beat <= 51) or (54 <= beat <= 59) or (72 <= beat <= 76)):
                    place_hit(drums_sig, oh_sample, ht, 0.38 * hat_scale)
                else:
                    vel = [0.22, 0.36, 0.48, 0.32][sub]
                    place_hit(drums_sig, ch_sample, ht, vel * hat_scale)

        # Snare builds: B19 (9.5-10.0s), B49 (24.5-25.0s), B70-71 (35.0-36.0s)
        if beat == 19 or beat == 49:
            for sub in range(4):
                place_hit(drums_sig, snare_sample, bt + sub * (BEAT_SEC / 4.0), 0.35 + 0.12 * sub)
        elif beat == 70:
            for sub in range(4):
                place_hit(drums_sig, snare_sample, bt + sub * (BEAT_SEC / 4.0), 0.30 + 0.10 * sub)
        elif beat == 71:
            for sub in range(8):
                place_hit(drums_sig, snare_sample, bt + sub * (BEAT_SEC / 8.0), 0.42 + 0.06 * sub)

    # S2 (4-8s) 低通处理 Kick 使其柔和引入；S7 26-27s 高通抽空全部鼓组与 Bass
    # 段落能量分段控制
    bass_gain = np.interp(
        t,
        [0.0, 3.9, 4.0, 9.5, 10.0, 25.9, 26.0, 27.0, 30.0, 34.0, 35.9, 36.0, 38.4, 39.2],
        [0.0, 0.0, 0.42, 0.55, 0.88, 0.88, 0.12, 0.92, 0.65, 0.72, 0.45, 0.96, 0.70, 0.0],
    )
    arp_gain = np.interp(
        t,
        [0.0, 1.0, 4.0, 10.0, 26.0, 27.0, 30.0, 36.0, 38.5, 40.4],
        [0.12, 0.28, 0.35, 0.42, 0.30, 0.45, 0.28, 0.50, 0.32, 0.0],
    )
    pad_gain = np.interp(
        t,
        [0.0, 1.5, 10.0, 27.0, 36.0, 38.5, 40.45],
        [0.25, 0.62, 0.55, 0.62, 0.75, 0.60, 0.0],
    )

    bass_stereo = ensure_stereo(bass_sig * bass_gain * kick_env_duck)
    bass_stereo = biquad_filter(bass_stereo, "lowpass", 520.0, 0.707)

    pad_final = pad_filtered * pad_gain[:, None] * (0.65 + 0.35 * kick_env_duck[:, None])
    arp_final = arp_sig * arp_gain[:, None] * (0.75 + 0.25 * kick_env_duck[:, None])

    # 在 S2 (4-8s) 与 S7 (26-27s) 滤波开关曲线上对总总线施加顺滑扫频
    bus = drums_sig * 0.85 + bass_stereo * 0.72 + pad_final * 0.48 + arp_final * 0.36

    # 添加轻微氛围空气空间感，避免干瘪
    bus_ambient = add_stereo_room(pad_final * 0.35 + arp_final * 0.25, wet=0.35, rt60=1.2, lpf_hz=4200.0)
    mix = bus + bus_ambient * 0.42

    # S3 9.0-10.0s & S7 26.0-27.0s & S9 34.5-36.0s 内嵌滤波推高
    hpf_cutoff = np.interp(
        t,
        [0.0, 8.8, 9.8, 9.98, 25.8, 26.85, 26.98, 34.2, 35.85, 35.98, 40.5],
        [28.0, 28.0, 320.0, 28.0, 28.0, 480.0, 28.0, 28.0, 340.0, 28.0, 28.0],
    )
    mix = dynamic_svf_filter(mix, hpf_cutoff, q=0.75, mode="highpass")

    # 软压缩 / 饱和，让总线紧致浑厚
    mix = soft_clip(mix * 1.15, drive=1.25)

    # 38.5s 到 40.5s 平滑衰减至零
    end_fade = np.ones(n_total)
    fade_start = int(38.5 * SR)
    fade_n = n_total - fade_start
    end_fade[fade_start:] = 0.5 * (1.0 + np.cos(np.pi * np.arange(fade_n) / fade_n))
    mix *= end_fade[:, None]
    return fade_edges(mix, fade_in_ms=10.0, fade_out_ms=30.0)


# ---------------------------------------------------------------------------
# 11 个电影级 Foley / SFX 合成器
# ---------------------------------------------------------------------------

def gen_whoosh_fast() -> np.ndarray:
    """0.80s 空气动力学快速扫风（运镜/元素飞入）。"""
    dur = 0.80
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(11)
    noise = pink_noise(n, rng)
    # 平滑钟形起落包络（峰值在 ~0.34s）
    env = np.sin(np.pi * (t / dur) ** 0.85) ** 1.8
    # 中心频率先升后降的空气流动感
    cutoff = 240.0 + 2300.0 * (np.sin(np.pi * (t / dur) ** 0.8) ** 1.5)
    swept = dynamic_svf_filter(noise * env, cutoff, q=1.55, mode="bandpass")
    # 立体声略微从左扫到右
    pan_curve = np.linspace(-0.35, 0.35, n)
    ang = (pan_curve + 1.0) * math.pi * 0.25
    st = np.stack([swept[:, 0] * np.cos(ang), swept[:, 1] * np.sin(ang)], axis=1)
    st += biquad_filter(pan_stereo(noise * env * 0.28, 0.0), "lowpass", 420.0, 0.707)
    st = add_stereo_room(st, wet=0.22, rt60=0.45, lpf_hz=4500.0)
    return fade_edges(soft_clip(st, 1.15), fade_in_ms=12.0, fade_out_ms=30.0)


def gen_whoosh_big() -> np.ndarray:
    """1.60s 低频厚重长扫风（大幅推拉/Hero 升起）。"""
    dur = 1.60
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(12)
    noise_low = pink_noise(n, rng)
    noise_air = pink_noise(n, np.random.default_rng(13))
    env = (np.sin(np.pi * (t / dur) ** 0.82)) ** 2.1
    cutoff_lo = 85.0 + 480.0 * (np.sin(np.pi * (t / dur) ** 0.85) ** 1.6)
    cutoff_hi = 380.0 + 2400.0 * (np.sin(np.pi * (t / dur) ** 0.78) ** 1.8)
    body = dynamic_svf_filter(noise_low * env, cutoff_lo, q=1.2, mode="bandpass") * 1.1
    air = dynamic_svf_filter(noise_air * env, cutoff_hi, q=1.4, mode="bandpass") * 0.65
    # 立体声轻微外扩
    st = np.stack([body[:, 0] + air[:, 0] * 0.9, body[:, 1] + air[:, 1] * 1.1], axis=1)
    st = add_stereo_room(st, wet=0.30, rt60=0.75, lpf_hz=4200.0)
    return fade_edges(soft_clip(st, 1.2), fade_in_ms=25.0, fade_out_ms=50.0)


def gen_impact_deep() -> np.ndarray:
    """2.20s 深沉电影亚低音重击 + 厅堂混响尾音（三大核心冲击专用）。"""
    dur = 2.20
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(21)

    # 1) 瞬态木质/皮革重锤起音（~25ms 内到达峰值）
    attack_env = 1.0 - np.exp(-t / 0.004)
    punch_freq = 36.0 + 140.0 * np.exp(-t / 0.032)
    phase = 2.0 * np.pi * np.cumsum(punch_freq) / SR
    sub_boom = np.sin(phase) * np.exp(-t / 0.58) * attack_env
    # 次低频 2次谐波厚度
    harm = np.sin(2.0 * phase) * np.exp(-t / 0.19) * 0.35 * attack_env

    # 2) 中低频爆破瞬态冲击噪声
    hit_noise = biquad_filter(pink_noise(n, rng), "lowpass", 1400.0, 0.75) * np.exp(-t / 0.055) * attack_env
    hi_transient = biquad_filter(pink_noise(n, np.random.default_rng(22)), "bandpass", 2400.0, 1.0) * np.exp(-t / 0.014) * attack_env * 0.35

    dry = pan_stereo(sub_boom * 0.95 + harm + hit_noise * 0.70 + hi_transient, 0.0)
    wet = add_stereo_room(dry, wet=0.52, rt60=1.55, pre_delay_ms=16.0, lpf_hz=2600.0)
    mixed = dry * 0.75 + wet * 0.65
    mixed = biquad_filter(mixed, "highpass", 28.0, 0.707)
    return fade_edges(soft_clip(mixed, 1.3), fade_in_ms=2.0, fade_out_ms=120.0)


def gen_riser_cine() -> np.ndarray:
    """2.00s 电影级指数上升滤波铺垫（f1020-1080 进终章）。"""
    dur = 2.00
    n = int(dur * SR)
    t = np.arange(n) / SR
    u = t / dur
    rng = np.random.default_rng(31)

    # 指数上升包络，在 1.94s 达峰后极短干净收尾以精准衔接 Impact
    env = (u ** 2.3) * np.where(t < 1.94, 1.0, np.cos(0.5 * np.pi * (t - 1.94) / 0.06))
    # 音高同步滑升的电影模拟层（非 8-bit 锯齿，带柔和正弦基底 + 次泛音）
    base_f = 65.0 * (2.0 ** (u * 2.2))
    phase = 2.0 * np.pi * np.cumsum(base_f) / SR
    tonal_l = np.sin(phase) * 0.55 + np.sin(2.0 * phase + 0.3) * 0.25 + np.sin(3.0 * phase) * 0.12
    tonal_r = np.sin(phase * 1.004) * 0.55 + np.sin(2.008 * phase + 0.9) * 0.25 + np.sin(3.01 * phase) * 0.12
    tonal = np.stack([tonal_l, tonal_r], axis=1)

    air = pink_noise(n, rng)
    raw = tonal * 0.55 + pan_stereo(air, 0.0) * 0.75
    cutoff = 130.0 * ((3600.0 / 130.0) ** u)
    swept = dynamic_svf_filter(raw * env[:, None], cutoff, q=1.7, mode="bandpass")
    st = add_stereo_room(swept, wet=0.32, rt60=0.9, lpf_hz=6200.0)
    return fade_edges(soft_clip(st, 1.2), fade_in_ms=25.0, fade_out_ms=15.0)


def gen_switch_studio() -> np.ndarray:
    """0.25s 真实物理录音棚机械拨动开关咔哒声（进卷关灯核心拟音）。"""
    dur = 0.25
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(41)

    # 第一击：拨片解锁微响 (0ms) + 第二主击：机械触点落锁清脆咔哒 (14ms)
    def mech_pulse(t_arr: np.ndarray, delay_s: float, amp: float, f1: float, f2: float) -> np.ndarray:
        dt = np.maximum(0.0, t_arr - delay_s)
        mask = (t_arr >= delay_s).astype(np.float64)
        # 金属弹簧片瞬态 + 面板腔体共振
        ring = (
            np.sin(2.0 * np.pi * f1 * dt) * np.exp(-dt / 0.0045) * 0.55
            + np.sin(2.0 * np.pi * f2 * dt) * np.exp(-dt / 0.0025) * 0.45
            + np.sin(2.0 * np.pi * 185.0 * dt) * np.exp(-dt / 0.011) * 0.65
        )
        burst = biquad_filter(rng.standard_normal(n), "bandpass", 2800.0, 1.3) * np.exp(-dt / 0.003) * 0.70
        return (ring + burst) * mask * amp

    sig = mech_pulse(t, 0.004, 0.35, 1450.0, 3400.0) + mech_pulse(t, 0.018, 1.00, 1850.0, 4100.0)
    st = add_stereo_room(pan_stereo(sig, 0.04), wet=0.22, rt60=0.28, pre_delay_ms=4.0, lpf_hz=6000.0)
    return fade_edges(soft_clip(st, 1.25), fade_in_ms=1.0, fade_out_ms=15.0)


def gen_page_flip() -> np.ndarray:
    """0.35s 纸张清脆翻动摩擦拟音（S2/S4/S6）。"""
    dur = 0.35
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(51)

    noise = pink_noise(n, rng)
    # 纸张起挑 (0.04s) + 弧形扫过摩擦主峰 (0.11s) + 落纸微扑 (0.21s)
    env = (
        0.35 * np.exp(-((t - 0.045) / 0.022) ** 2)
        + 1.00 * np.exp(-((t - 0.115) / 0.036) ** 2)
        + 0.45 * np.exp(-((t - 0.215) / 0.028) ** 2)
    )
    # 纸张纤维高频摩擦 + 低频纸面弹性扑动
    cutoff = np.interp(t, [0.0, 0.11, 0.24, 0.35], [1600.0, 4400.0, 2600.0, 1400.0])
    crisp = dynamic_svf_filter(noise * env, cutoff, q=1.1, mode="bandpass")
    thump = pan_stereo(biquad_filter(noise * env, "bandpass", 280.0, 1.4) * 0.45, 0.0)
    st = crisp + thump
    st = add_stereo_room(st, wet=0.18, rt60=0.30, pre_delay_ms=5.0, lpf_hz=6800.0)
    return fade_edges(soft_clip(st, 1.1), fade_in_ms=4.0, fade_out_ms=20.0)


def gen_shutter_click() -> np.ndarray:
    """0.25s 相机/确认清脆快门点击拟音。"""
    dur = 0.25
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(61)

    def leaf(delay_s: float, amp: float, f_hi: float) -> np.ndarray:
        dt = np.maximum(0.0, t - delay_s)
        mask = (t >= delay_s).astype(np.float64)
        body = np.sin(2.0 * np.pi * 235.0 * dt) * np.exp(-dt / 0.008) * 0.55
        blade = (
            np.sin(2.0 * np.pi * f_hi * dt) * np.exp(-dt / 0.0032) * 0.5
            + biquad_filter(rng.standard_normal(n), "bandpass", f_hi * 1.15, 1.4) * np.exp(-dt / 0.0035) * 0.85
        )
        return (body + blade) * mask * amp

    # 前帘开启 + 32ms 后后帘复位
    sig = leaf(0.012, 1.0, 2650.0) + leaf(0.046, 0.62, 3250.0)
    st = add_stereo_room(pan_stereo(sig, -0.04), wet=0.20, rt60=0.25, pre_delay_ms=4.0, lpf_hz=7000.0)
    return fade_edges(soft_clip(st, 1.2), fade_in_ms=1.0, fade_out_ms=15.0)


def _gen_key_tap(seed: int, body_hz: float, click_hz: float, pan: float) -> np.ndarray:
    """单次机械键盘敲击拟音（0.12s，真实轴体触底+键帽腔体共振）。"""
    dur = 0.12
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed)

    # 触底在 ~14ms 达峰
    d = 0.012
    dt = np.maximum(0.0, t - d)
    mask = (t >= d).astype(np.float64)
    # 键帽塑料/PBT 腔体共振 + 定位板短促阻尼
    cavity = (
        np.sin(2.0 * np.pi * body_hz * dt) * np.exp(-dt / 0.0085) * 0.70
        + np.sin(2.0 * np.pi * (body_hz * 2.15) * dt) * np.exp(-dt / 0.0042) * 0.35
    )
    snap = biquad_filter(rng.standard_normal(n), "bandpass", click_hz, 1.35) * np.exp(-dt / 0.0028) * 0.85
    # 极微弱弹簧回弹（约 34ms 后）
    dt_up = np.maximum(0.0, t - 0.044)
    upstroke = (
        biquad_filter(rng.standard_normal(n), "bandpass", click_hz * 1.25, 1.6)
        * np.exp(-dt_up / 0.0022)
        * (t >= 0.044)
        * 0.26
    )
    sig = (cavity + snap) * mask + upstroke
    st = add_stereo_room(pan_stereo(sig, pan), wet=0.14, rt60=0.18, pre_delay_ms=2.5, lpf_hz=6200.0)
    return fade_edges(soft_clip(st, 1.15), fade_in_ms=1.0, fade_out_ms=10.0)


def gen_key_tap_a() -> np.ndarray:
    return _gen_key_tap(seed=71, body_hz=335.0, click_hz=2450.0, pan=-0.06)


def gen_key_tap_b() -> np.ndarray:
    return _gen_key_tap(seed=72, body_hz=415.0, click_hz=3050.0, pan=0.06)


def gen_sparkle_shimmer() -> np.ndarray:
    """1.80s 高频和声星芒微光扫过（Hero 扫光 / 终章琥珀星芒）。"""
    dur = 1.80
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(81)

    # A 大调/九度竖琴泛音簇（非合成器 beep，纯柔和正弦+空气扫过）
    notes = [880.0, 1108.73, 1318.51, 1648.14, 1760.0, 2217.46, 2637.02]
    st = np.zeros((n, 2), dtype=np.float64)
    for idx, f in enumerate(notes):
        t_start = 0.06 + idx * 0.058
        dt = np.maximum(0.0, t - t_start)
        active = (t >= t_start).astype(np.float64)
        # 柔和丝绸起音（避免硬切产生电子感）
        env = (1.0 - np.exp(-dt / 0.032)) * np.exp(-dt / 0.55) * active
        tone = np.sin(2.0 * np.pi * f * dt) * 0.65 + np.sin(2.0 * np.pi * f * 2.0 * dt) * 0.14 * np.exp(-dt / 0.25)
        pan = -0.55 + 1.10 * (idx / (len(notes) - 1))
        st += pan_stereo(tone * env, pan) * 0.28

    # 高频丝绸空气微光铺底
    air = biquad_filter(pink_noise(n, rng), "bandpass", 4800.0, 1.5)
    air_env = np.sin(np.pi * (t / dur) ** 0.75) ** 2.2
    st += pan_stereo(air * air_env * 0.24, 0.0)
    st = add_stereo_room(st, wet=0.48, rt60=1.35, pre_delay_ms=10.0, lpf_hz=8500.0)
    return fade_edges(soft_clip(st, 1.05), fade_in_ms=20.0, fade_out_ms=100.0)


def gen_counter_tick() -> np.ndarray:
    """0.10s 精密机械计数器滴答音（S7 710 数字滚动，类似精密机械腕表棘轮）。"""
    dur = 0.10
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(91)

    d = 0.008
    dt = np.maximum(0.0, t - d)
    mask = (t >= d).astype(np.float64)
    # 极短机械金属棘齿共振（避免持续音调像电子滴声）
    tick = (
        np.sin(2.0 * np.pi * 3450.0 * dt) * np.exp(-dt / 0.0022) * 0.55
        + np.sin(2.0 * np.pi * 1120.0 * dt) * np.exp(-dt / 0.0038) * 0.45
        + np.sin(2.0 * np.pi * 245.0 * dt) * np.exp(-dt / 0.0055) * 0.50
    )
    burst = biquad_filter(rng.standard_normal(n), "bandpass", 4200.0, 1.8) * np.exp(-dt / 0.0018) * 0.65
    sig = (tick + burst) * mask
    st = add_stereo_room(pan_stereo(sig, 0.03), wet=0.14, rt60=0.16, pre_delay_ms=2.0, lpf_hz=6800.0)
    return fade_edges(soft_clip(st, 1.15), fade_in_ms=0.8, fade_out_ms=8.0)


# ---------------------------------------------------------------------------
# 检验工具：ffprobe + volumedetect + 解码后攻击峰测量
# ---------------------------------------------------------------------------

def measure_mp3_metrics(mp3_path: Path) -> dict:
    """
    使用 ffprobe、ffmpeg volumedetect 和解码 PCM 精确测量：
    - duration_sec
    - max_volume_db / mean_volume_db
    - attack_peak_sec / attack_peak_frames (在 30fps 下的攻击峰偏移)
    """
    probe = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(mp3_path),
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    duration_sec = float(probe.stdout.strip())

    vol = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-i",
            str(mp3_path),
            "-af",
            "volumedetect",
            "-f",
            "null",
            "NUL" if os.name == "nt" else "/dev/null",
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    max_vol = None
    mean_vol = None
    for line in vol.stderr.splitlines():
        if "max_volume:" in line:
            max_vol = float(line.split("max_volume:")[1].strip().split()[0])
        elif "mean_volume:" in line:
            mean_vol = float(line.split("mean_volume:")[1].strip().split()[0])

    # 解码成 f32le 测量实际攻击峰偏移（排除 MP3 编码前导静音对视觉对齐的影响）
    pcm = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(mp3_path),
            "-f",
            "f32le",
            "-ac",
            "2",
            "-ar",
            str(SR),
            "-",
        ],
        capture_output=True,
        check=True,
    )
    samples = np.frombuffer(pcm.stdout, dtype=np.float32).reshape(-1, 2)
    # 5ms 滑动 RMS 能量包络求真实感知攻击峰（比单样本毛刺更稳）
    mono_abs = np.max(np.abs(samples), axis=1)
    win_n = max(1, int(0.005 * SR))
    kernel = np.ones(win_n, dtype=np.float64) / win_n
    env = np.convolve(mono_abs, kernel, mode="same")
    peak_idx = int(np.argmax(env))
    peak_sec = peak_idx / SR
    peak_frames = peak_sec * FPS

    return {
        "file": mp3_path.name,
        "duration_sec": round(duration_sec, 4),
        "max_volume_db": max_vol,
        "mean_volume_db": mean_vol,
        "attack_peak_sec": round(peak_sec, 4),
        "attack_peak_frames": round(peak_frames, 2),
    }


def main() -> None:
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    SFX_DIR.mkdir(parents=True, exist_ok=True)

    print("1/3 合成 120 BPM BGM (bgm-vox-ink.mp3)...")
    bgm = build_bgm()
    bgm_path = AUDIO_DIR / "bgm-vox-ink.mp3"
    export_mp3(bgm, bgm_path, target_db=-1.2)

    sfx_generators: dict[str, Callable[[], np.ndarray]] = {
        "whoosh-fast.mp3": gen_whoosh_fast,
        "whoosh-big.mp3": gen_whoosh_big,
        "impact-deep.mp3": gen_impact_deep,
        "riser-cine.mp3": gen_riser_cine,
        "switch-studio.mp3": gen_switch_studio,
        "page-flip.mp3": gen_page_flip,
        "shutter-click.mp3": gen_shutter_click,
        "key-tap-a.mp3": gen_key_tap_a,
        "key-tap-b.mp3": gen_key_tap_b,
        "sparkle-shimmer.mp3": gen_sparkle_shimmer,
        "counter-tick.mp3": gen_counter_tick,
    }

    print(f"2/3 合成 {len(sfx_generators)} 个电影级 SFX...")
    metrics: dict[str, dict] = {}
    metrics["bgm-vox-ink.mp3"] = measure_mp3_metrics(bgm_path)

    for fname, fn in sfx_generators.items():
        sig = fn()
        out_p = SFX_DIR / fname
        # 严格限制峰值 <= -1.0 dB，MP3 编码后仍稳定 <= -0.5 dB 无削波
        export_mp3(sig, out_p, target_db=-1.2)
        metrics[fname] = measure_mp3_metrics(out_p)

    META_PATH.write_text(json.dumps(metrics, indent=2, ensure_ascii=False), encoding="utf-8")

    print("3/3 检验结果摘要 (ffprobe + volumedetect + 30fps peakOffset):")
    for k, m in metrics.items():
        print(
            f"  - {k:20s} | dur={m['duration_sec']:6.3f}s | "
            f"max={m['max_volume_db']:5.1f} dB | mean={m['mean_volume_db']:5.1f} dB | "
            f"peakOffset={m['attack_peak_frames']:5.2f}f ({m['attack_peak_sec']*1000:6.1f}ms)"
        )
        if m["max_volume_db"] is None or m["max_volume_db"] > -0.5:
            raise RuntimeError(f"Peak check failed for {k}: {m['max_volume_db']} dB > -0.5 dB")


if __name__ == "__main__":
    main()
