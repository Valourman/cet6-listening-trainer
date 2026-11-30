#!/usr/bin/env node
/**
 * 生成内置无缝循环白噪音 `.opus` 音频资产到 `assets/ambient/`。
 *
 * 原理：
 *   1. 纯 Node.js 合成 48kHz 单声道 float32 波形（总长 N + F，F = 1.5s 交叉淡化区）；
 *   2. 对前 F 个样本做等功率交叉淡化：out[i] = raw[i] * sin(pi/2 * t) + raw[N + i] * cos(pi/2 * t)，
 *      使得 out[N - 1] -> out[0] 等价于 raw[N - 1] -> raw[N]，实现采样级无缝循环；
 *   3. 写入临时 16-bit PCM WAV，再调用 ffmpeg 编码为 32kbps 单声道 Opus。
 *
 * 用法：node scripts/audio/generate-ambient.mjs [--force]
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const AMBIENT_DIR = join(PROJECT_ROOT, 'assets', 'ambient')
const SAMPLE_RATE = 48000
const CROSSFADE_SEC = 1.5
const CROSSFADE_SAMPLES = Math.round(SAMPLE_RATE * CROSSFADE_SEC)

/** 确定性伪随机数生成器（Mulberry32），保证每次运行产物一致 */
function createRng(seed) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 高斯近似白噪声（均值为 0，方差约 1） */
function nextGaussian(rng) {
  let sum = 0
  for (let i = 0; i < 6; i += 1) {
    sum += rng() * 2 - 1
  }
  return sum / Math.sqrt(2)
}

/** Paul Kellet 粉红噪声滤波器状态 */
function createPinkFilter() {
  let b0 = 0
  let b1 = 0
  let b2 = 0
  let b3 = 0
  let b4 = 0
  let b5 = 0
  let b6 = 0
  return (white) => {
    b0 = 0.99886 * b0 + white * 0.0555179
    b1 = 0.99332 * b1 + white * 0.0750759
    b2 = 0.969 * b2 + white * 0.153852
    b3 = 0.8665 * b3 + white * 0.3104856
    b4 = 0.55 * b4 + white * 0.5329522
    b5 = -0.7616 * b5 - white * 0.016898
    const out = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362
    b6 = white * 0.115926
    return out * 0.11
  }
}

/** 一阶低通滤波器 */
function createLowpass(cutoffHz) {
  const rc = 1 / (2 * Math.PI * cutoffHz)
  const dt = 1 / SAMPLE_RATE
  const alpha = dt / (rc + dt)
  let prev = 0
  return (x) => {
    prev = prev + alpha * (x - prev)
    return prev
  }
}

/** 一阶高通滤波器 */
function createHighpass(cutoffHz) {
  const rc = 1 / (2 * Math.PI * cutoffHz)
  const dt = 1 / SAMPLE_RATE
  const alpha = rc / (rc + dt)
  let prevIn = 0
  let prevOut = 0
  return (x) => {
    prevOut = alpha * (prevOut + x - prevIn)
    prevIn = x
    return prevOut
  }
}

/** 01：柔和粉噪（遮蔽突兀环境杂音） */
function synthesizePinkNoise(totalSamples, rng) {
  const out = new Float32Array(totalSamples)
  const pink = createPinkFilter()
  const hp = createHighpass(65)
  const lp1 = createLowpass(3800)
  const lp2 = createLowpass(4800)
  for (let i = 0; i < totalSamples; i += 1) {
    const sample = lp2(lp1(hp(pink(nextGaussian(rng)))))
    out[i] = sample * 0.24
  }
  return out
}

/** 02：窗外细雨（雨幕底噪 + 轻柔细雨颗粒） */
function synthesizeLightRain(totalSamples, rng) {
  const out = new Float32Array(totalSamples)
  const pinkBase = createPinkFilter()
  const baseLp = createLowpass(2400)
  const baseHp = createHighpass(90)
  const dropHp = createHighpass(1100)
  const dropLp = createLowpass(6500)

  let dropEnv = 0
  let dropTonePhase = 0
  let dropToneFreq = 2200

  for (let i = 0; i < totalSamples; i += 1) {
    // 温和起伏的雨幕底噪
    const swell = 0.92 + 0.08 * Math.sin((2 * Math.PI * i) / (SAMPLE_RATE * 9))
    const bed = baseLp(baseHp(pinkBase(nextGaussian(rng)))) * 0.21 * swell

    // 泊松细小雨滴触窗声（极轻柔、高频快衰）
    if (rng() < 0.00055) {
      dropEnv = Math.max(dropEnv, 0.03 + rng() * 0.055)
      dropToneFreq = 1600 + rng() * 2400
    }
    dropEnv *= 0.9965
    dropTonePhase += (2 * Math.PI * dropToneFreq) / SAMPLE_RATE
    const splash =
      dropLp(dropHp(nextGaussian(rng) * 0.6 + Math.sin(dropTonePhase) * 0.25)) * dropEnv

    out[i] = bed + splash
  }
  return out
}

/** 03：自习室底噪（低频空调稳态气流 + 微弱室内空间感） */
function synthesizeStudyRoom(totalSamples, rng) {
  const out = new Float32Array(totalSamples)
  const pink = createPinkFilter()
  const airLp1 = createLowpass(620)
  const airLp2 = createLowpass(950)
  const airHp = createHighpass(45)
  const roomPink = createPinkFilter()
  const roomBpHp = createHighpass(260)
  const roomBpLp = createLowpass(1600)

  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / SAMPLE_RATE
    const breath = 0.94 + 0.06 * Math.sin(2 * Math.PI * 0.085 * t)
    const air = airLp2(airLp1(airHp(pink(nextGaussian(rng))))) * 0.34 * breath
    const room = roomBpLp(roomBpHp(roomPink(nextGaussian(rng)))) * 0.07
    const hum =
      (Math.sin(2 * Math.PI * 100 * t) * 0.006 + Math.sin(2 * Math.PI * 150 * t) * 0.003) *
      breath
    out[i] = air + room + hum
  }
  return out
}

/** 04：考场环境声（教室空气底噪 + 偶发极轻翻纸/微动静） */
function synthesizeExamHall(totalSamples, rng) {
  const out = new Float32Array(totalSamples)
  const pink = createPinkFilter()
  const hallLp = createLowpass(1200)
  const hallHp = createHighpass(55)

  const paperHp = createHighpass(900)
  const paperLp = createLowpass(4200)

  let rustleRemain = 0
  let rustleTotal = 1
  let rustleAmp = 0
  let rustleSubEnv = 0

  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / SAMPLE_RATE
    const bed = hallLp(hallHp(pink(nextGaussian(rng)))) * 0.21

    // 约每 5~9 秒偶发一次极轻翻试卷摩擦声（避开首尾交叉区以便循环自然）
    if (
      rustleRemain <= 0 &&
      i > CROSSFADE_SAMPLES &&
      i < totalSamples - CROSSFADE_SAMPLES * 2 &&
      rng() < 1 / (SAMPLE_RATE * 6.5)
    ) {
      rustleTotal = Math.round(SAMPLE_RATE * (0.28 + rng() * 0.25))
      rustleRemain = rustleTotal
      rustleAmp = 0.032 + rng() * 0.025
    }

    let rustle = 0
    if (rustleRemain > 0) {
      const progress = 1 - rustleRemain / rustleTotal
      const win = Math.sin(Math.PI * progress)
      // 模拟纸张摩擦的轻微高频起伏
      rustleSubEnv = 0.85 * rustleSubEnv + 0.15 * (0.6 + 0.4 * rng())
      rustle = paperLp(paperHp(nextGaussian(rng))) * rustleAmp * win * rustleSubEnv
      rustleRemain -= 1
    }

    // 极轻微的远景教室低频共鸣
    const ambience = Math.sin(2 * Math.PI * 112 * t) * 0.0025
    out[i] = bed + rustle + ambience
  }
  return out
}

/** 将长度 N + F 的波形首尾等功率交叉淡化为长度 N 的无缝循环波形 */
function applyCrossfadeLoop(raw, loopSamples) {
  const result = new Float32Array(loopSamples)
  // 先拷贝交叉淡化区之后的主体
  for (let i = CROSSFADE_SAMPLES; i < loopSamples; i += 1) {
    result[i] = raw[i]
  }
  // 前 F 个样本做等功率交叉淡化：tail 渐出 + head 渐入
  for (let i = 0; i < CROSSFADE_SAMPLES; i += 1) {
    const ratio = i / CROSSFADE_SAMPLES
    const fadeIn = Math.sin(0.5 * Math.PI * ratio)
    const fadeOut = Math.cos(0.5 * Math.PI * ratio)
    result[i] = raw[i] * fadeIn + raw[loopSamples + i] * fadeOut
  }
  // 软限幅防止任何孤立峰值溢出 [-1, 1]
  for (let i = 0; i < loopSamples; i += 1) {
    const v = result[i]
    result[i] = Math.abs(v) > 0.9 ? Math.tanh(v) : v
  }
  return result
}

/** 写入单声道 16-bit PCM WAV */
function writeMonoWav(filePath, samples) {
  const numSamples = samples.length
  const dataSize = numSamples * 2
  const buf = Buffer.alloc(44 + dataSize)

  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16) // PCM fmt chunk size
  buf.writeUInt16LE(1, 20) // PCM format
  buf.writeUInt16LE(1, 22) // mono
  buf.writeUInt32LE(SAMPLE_RATE, 24)
  buf.writeUInt32LE(SAMPLE_RATE * 2, 28) // byte rate
  buf.writeUInt16LE(2, 32) // block align
  buf.writeUInt16LE(16, 34) // bits per sample
  buf.write('data', 36)
  buf.writeUInt32LE(dataSize, 40)

  for (let i = 0; i < numSamples; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]))
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2)
  }

  writeFileSync(filePath, buf)
}

const TRACKS = [
  {
    fileName: '01-pink-noise.opus',
    durationSec: 32,
    seed: 0x20261101,
    synthesize: synthesizePinkNoise
  },
  {
    fileName: '02-light-rain.opus',
    durationSec: 36,
    seed: 0x20261102,
    synthesize: synthesizeLightRain
  },
  {
    fileName: '03-study-room.opus',
    durationSec: 36,
    seed: 0x20261103,
    synthesize: synthesizeStudyRoom
  },
  {
    fileName: '04-exam-hall.opus',
    durationSec: 40,
    seed: 0x20261104,
    synthesize: synthesizeExamHall
  }
]

function main() {
  const force = process.argv.includes('--force')
  mkdirSync(AMBIENT_DIR, { recursive: true })
  const workDir = mkdtempSync(join(tmpdir(), 'vox-ink-ambient-'))

  try {
    for (const track of TRACKS) {
      const outPath = join(AMBIENT_DIR, track.fileName)
      if (!force && existsSync(outPath) && statSync(outPath).size > 1024) {
        console.log(`[ambient] 已存在，跳过：${track.fileName}（传 --force 可重生成）`)
        continue
      }

      const loopSamples = Math.round(track.durationSec * SAMPLE_RATE)
      const raw = track.synthesize(loopSamples + CROSSFADE_SAMPLES, createRng(track.seed))
      const looped = applyCrossfadeLoop(raw, loopSamples)
      const wavPath = join(workDir, `${track.fileName}.wav`)
      writeMonoWav(wavPath, looped)

      execFileSync(
        'ffmpeg',
        [
          '-y',
          '-loglevel',
          'error',
          '-i',
          wavPath,
          '-c:a',
          'libopus',
          '-b:a',
          '32k',
          '-ac',
          '1',
          '-ar',
          String(SAMPLE_RATE),
          '-application',
          'audio',
          outPath
        ],
        { stdio: 'inherit' }
      )

      const sizeKB = (statSync(outPath).size / 1024).toFixed(1)
      console.log(`[ambient] 已生成 ${track.fileName} (${track.durationSec}s, ${sizeKB} KB)`)
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
}

main()
