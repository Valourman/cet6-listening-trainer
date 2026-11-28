import { _electron as electron } from '../.capture-tools/node_modules/playwright-core/index.mjs'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const PROMO_DIR = resolve(__dirname, '..')
const ROOT_DIR = resolve(PROMO_DIR, '..')
const TEXTURES_DIR = join(PROMO_DIR, 'public', 'textures')
const LAYOUT_PATH = join(PROMO_DIR, 'public', 'layout.json')
const TMP_USER_DATA = join(PROMO_DIR, '.tmp-userdata')

const EXE_PATH = join(ROOT_DIR, 'release', 'latest', 'win-unpacked', '声墨四六级.exe')
const ELECTRON_FALLBACK = join(ROOT_DIR, 'node_modules', 'electron', 'dist', 'electron.exe')
const MAIN_JS_FALLBACK = join(ROOT_DIR, 'out', 'main', 'index.js')
const SEED_DB_PATH = join(ROOT_DIR, 'resources', 'seed.db')

const TARGET_WIDTH = 1440
const TARGET_HEIGHT = 900

function readPngDimensions(filePath) {
  const buf = readFileSync(filePath)
  const width = buf.readUInt32BE(16)
  const height = buf.readUInt32BE(20)
  return { width, height }
}

async function waitSettle(page, ms = 850) {
  await page.evaluate(async () => {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready
    }
  })
  await page.waitForTimeout(ms)
}

async function captureCdpPng(cdp, outPath, clip = null) {
  const params = {
    format: 'png',
    fromSurface: true,
    clip: clip
      ? { x: clip.x, y: clip.y, width: clip.width, height: clip.height, scale: 2 }
      : { x: 0, y: 0, width: TARGET_WIDTH, height: TARGET_HEIGHT, scale: 2 }
  }
  const { data } = await cdp.send('Page.captureScreenshot', params)
  writeFileSync(outPath, Buffer.from(data, 'base64'))
}

async function setupWindowAndLightTheme(electronApp, page) {
  await electronApp.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    if (!win) return
    win.setMinimumSize(1024, 680)
    win.setContentSize(1440, 900)
    win.center()
    win.show()
  })

  // 通过 CDP Emulation.setDeviceMetricsOverride 锁定严格 1440×900 逻辑视口 + 2x DPR (2880×1800)，
  // 彻底绕过宿主显示器尺寸限制并消除任何右下角缩放留白
  let cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: TARGET_WIDTH,
    height: TARGET_HEIGHT,
    deviceScaleFactor: 2,
    mobile: false
  })
  await page.waitForTimeout(200)
  const vpCheck = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    dpr: window.devicePixelRatio
  }))
  console.log('[capture] Viewport metrics:', vpCheck)

  // 强制切换为 Editorial 亮色主题（不受宿主 Windows 深色模式影响）
  const themeState = await page.evaluate(() => document.documentElement.dataset.theme)
  if (themeState !== 'light') {
    await page.evaluate(() => {
      try {
        const raw = localStorage.getItem('cet6-settings')
        const parsed = raw ? JSON.parse(raw) : { state: {}, version: 0 }
        parsed.state = {
          ...(parsed.state || {}),
          themeMode: 'light',
          preferredLightThemeId: 'editorial-paper',
          sidebarCollapsed: false
        }
        localStorage.setItem('cet6-settings', JSON.stringify(parsed))
      } catch {
        // ignore
      }
    })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('nav[aria-label="主导航"]', { timeout: 25000 })
    cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: TARGET_WIDTH,
      height: TARGET_HEIGHT,
      deviceScaleFactor: 2,
      mobile: false
    })
  }

  const finalTheme = await page.evaluate(() => document.documentElement.dataset.theme)
  if (finalTheme !== 'light') {
    const themeBtn = page.locator('button[aria-label*="主题"], button[title*="主题"]').first()
    if (await themeBtn.count()) {
      await themeBtn.click()
      await page.waitForTimeout(250)
      const lightOpt = page.getByRole('radio', { name: '浅色' }).or(page.getByRole('button', { name: '浅色' })).first()
      if (await lightOpt.count()) {
        await lightOpt.click()
        await page.waitForTimeout(300)
      }
      await page.keyboard.press('Escape')
    }
  }

  await waitSettle(page, 900)
  return cdp
}

async function launchApp() {
  const usePackaged = existsSync(EXE_PATH)
  const executablePath = usePackaged ? EXE_PATH : ELECTRON_FALLBACK
  // 启动时不强制 dpr，由 CDP Emulation.setDeviceMetricsOverride 统一锁定 1440x900 @ 2x (2880x1800)
  const args = usePackaged
    ? [`--user-data-dir=${TMP_USER_DATA}`]
    : [MAIN_JS_FALLBACK, `--user-data-dir=${TMP_USER_DATA}`]

  console.log(`[capture] Launching ${usePackaged ? 'packaged exe' : 'electron.exe'}: ${executablePath}`)

  const electronApp = await electron.launch({
    executablePath,
    args,
    cwd: usePackaged ? dirname(EXE_PATH) : ROOT_DIR,
    env: {
      ...process.env,
      NODE_ENV: 'production'
    }
  })

  const page = await electronApp.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.waitForSelector('nav[aria-label="主导航"]', { timeout: 30000 })
  return { electronApp, page }
}

async function captureHeroCardTransparent(cdp, page, outPath, fullImgWidth) {
  const firstCard = page.locator('.paper-card').first()
  await firstCard.scrollIntoViewIfNeeded()
  await page.waitForTimeout(200)

  const box = await firstCard.boundingBox()
  const vpWidth = await page.evaluate(() => window.innerWidth)
  const scale = fullImgWidth / vpWidth

  // 临时把所有祖先元素背景透明 + CDP 透明画布背景，以便截出带真实圆角透明边缘的 2x 高清卡片抠图
  await cdp.send('Emulation.setDefaultBackgroundColorOverride', {
    color: { r: 0, g: 0, b: 0, a: 0 }
  })
  await page.evaluate(() => {
    const card = document.querySelector('.paper-card')
    if (!card) return
    document.documentElement.dataset.captureCardBackupHtmlBg = document.documentElement.style.background
    document.body.dataset.captureCardBackupBodyBg = document.body.style.background
    document.documentElement.style.setProperty('background', 'transparent', 'important')
    document.body.style.setProperty('background', 'transparent', 'important')
    // 隐藏同一排旁边的卡片和页面标题区以免投影/邻近边框干扰
    let el = card.parentElement
    while (el && el !== document.body) {
      el.dataset.captureBgBackup = el.style.backgroundColor || ''
      el.dataset.captureBgImgBackup = el.style.backgroundImage || ''
      el.style.setProperty('background-color', 'transparent', 'important')
      el.style.setProperty('background-image', 'none', 'important')
      el = el.parentElement
    }
  })

  if (box) {
    await captureCdpPng(cdp, outPath, {
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height
    })
  } else {
    await firstCard.screenshot({ path: outPath, omitBackground: true })
  }

  await cdp.send('Emulation.setDefaultBackgroundColorOverride')
  await page.evaluate(() => {
    document.documentElement.style.background =
      document.documentElement.dataset.captureCardBackupHtmlBg || ''
    document.body.style.background = document.body.dataset.captureCardBackupBodyBg || ''
    delete document.documentElement.dataset.captureCardBackupHtmlBg
    delete document.body.dataset.captureCardBackupBodyBg
    const card = document.querySelector('.paper-card')
    let el = card ? card.parentElement : null
    while (el && el !== document.body) {
      if ('captureBgBackup' in el.dataset) {
        el.style.backgroundColor = el.dataset.captureBgBackup || ''
        el.style.backgroundImage = el.dataset.captureBgImgBackup || ''
        delete el.dataset.captureBgBackup
        delete el.dataset.captureBgImgBackup
      }
      el = el.parentElement
    }
  })

  return {
    css: box
      ? { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height) }
      : null,
    px: box
      ? {
          x: Math.round(box.x * scale),
          y: Math.round(box.y * scale),
          w: Math.round(box.width * scale),
          h: Math.round(box.height * scale)
        }
      : null,
    scale
  }
}

async function seedRichStatsDatabase(dbPath) {
  const pyScript = `
import sqlite3, json
from datetime import datetime, timedelta, timezone

conn = sqlite3.connect(r"${dbPath.replace(/\\/g, '\\\\')}")
cur = conn.cursor()

now = datetime.now(timezone.utc)
def iso(days_ago, hour=14):
    d = (now - timedelta(days=days_ago)).replace(hour=hour, minute=20, second=0, microsecond=0)
    return d.strftime("%Y-%m-%dT%H:%M:%S.000Z")

papers = cur.execute("SELECT id, level, year, month, set_no, title FROM papers ORDER BY year DESC, month DESC LIMIT 6").fetchall()
reading_papers = cur.execute("SELECT id, level, year, month, set_no, title FROM reading_papers ORDER BY year DESC, month DESC LIMIT 6").fetchall()

# 1. 插入 5 次听力真题作答（覆盖近 12 天，提升正确率曲线）
listening_scores = [164.5, 178.0, 189.5, 198.0, 211.5]
listening_corrects = [16, 18, 20, 21, 23]
for i, p in enumerate(papers[:5]):
    pid = p[0]
    days_ago = 12 - i * 2
    started = iso(days_ago, 10)
    finished = iso(days_ago, 10).replace(":20:00", ":46:00")
    cur.execute(
        "INSERT INTO attempts (paper_id, mode, status, started_at, finished_at, duration_ms, total_count, correct_count, scaled_score) VALUES (?, ?, 'submitted', ?, ?, ?, 25, ?, ?)",
        (pid, 'mock' if i % 2 == 0 else 'practice', started, finished, 26 * 60 * 1000, listening_corrects[i], listening_scores[i])
    )
    aid = cur.lastrowid
    qs = cur.execute("SELECT id, answer_label, q_no FROM questions WHERE paper_id = ? ORDER BY q_no", (pid,)).fetchall()
    correct_target = listening_corrects[i]
    for qi, (qid, ans, qno) in enumerate(qs):
        is_ok = 1 if qi < correct_target else 0
        sel = ans if is_ok else ('B' if ans != 'B' else 'A')
        cur.execute(
            "INSERT INTO attempt_answers (attempt_id, question_id, selected_label, is_correct, time_spent_ms, flagged) VALUES (?, ?, ?, ?, ?, 0)",
            (aid, qid, sel, is_ok, 45000)
        )
        if not is_ok and i >= 3:
            cur.execute(
                "INSERT OR IGNORE INTO wrong_book (question_id, wrong_count, last_wrong_at, mastered, tags, updated_at) VALUES (?, 1, ?, 0, ?, ?)",
                (qid, finished, json.dumps(["连读弱读", "同义替换"] if qno <= 15 else ["推断主旨", "数字细节"], ensure_ascii=False), finished)
            )

# 2. 插入 4 次阅读真题作答
reading_scores = [171.0, 186.5, 201.0, 214.0]
reading_corrects = [19, 21, 23, 25]
for i, rp in enumerate(reading_papers[:4]):
    rpid = rp[0]
    days_ago = 10 - i * 2
    started = iso(days_ago, 15)
    finished = iso(days_ago, 15).replace(":20:00", ":58:00")
    cur.execute(
        "INSERT INTO reading_attempts (paper_id, scope, mode, duration_ms, total_count, correct_count, scaled_score, started_at, finished_at) VALUES (?, 'full', 'practice', ?, 30, ?, ?, ?, ?)",
        (rpid, 38 * 60 * 1000, reading_corrects[i], reading_scores[i], started, finished)
    )
    raid = cur.lastrowid
    rqs = cur.execute("SELECT id, answer_label FROM reading_questions WHERE paper_id = ? ORDER BY q_no", (rpid,)).fetchall()
    for qi, (rqid, rans) in enumerate(rqs):
        is_ok = 1 if qi < reading_corrects[i] else 0
        sel = rans if is_ok else ('C' if rans != 'C' else 'D')
        cur.execute(
            "INSERT INTO reading_attempt_answers (attempt_id, question_id, selected_label, is_correct) VALUES (?, ?, ?, ?)",
            (raid, rqid, sel, is_ok)
        )

# 3. 插入写作与翻译练习记录（含 AI 批改分数）
wt_sets = ["cet6-2025-12-1", "cet6-2025-06-1", "cet6-2024-12-1", "cet6-2024-06-1"]
w_scores = [74.5, 79.0, 84.0, 88.5]
t_scores = [71.0, 77.5, 82.5, 87.0]
for i, sk in enumerate(wt_sets):
    dt = iso(9 - i * 2, 19)
    cur.execute(
        "INSERT INTO writing_translation_submissions (set_key, task_type, content, word_count, duration_ms, ai_feedback, ai_score, ai_model, created_at, updated_at) VALUES (?, 'writing', 'In the era of rapid technological evolution...', ?, ?, '结构清晰，论证充分。', ?, 'deepseek-chat', ?, ?)",
        (sk, 155 + i * 8, 25 * 60 * 1000, w_scores[i], dt, dt)
    )
    cur.execute(
        "INSERT INTO writing_translation_submissions (set_key, task_type, content, word_count, duration_ms, ai_feedback, ai_score, ai_model, created_at, updated_at) VALUES (?, 'translation', 'In recent years, green innovation has transformed...', ?, ?, '句式地道，专有名词准确。', ?, 'deepseek-chat', ?, ?)",
        (sk, 128 + i * 6, 22 * 60 * 1000, t_scores[i], dt, dt)
    )

# 4. 插入 3 场 710 分全真整卷模考完赛走势
mock_totals = [
    ("mock-demo-1", 11, "2024.12 CET-6 第 1 套", 168.0, 174.0, 76.0, 74.0, 492.0),
    ("mock-demo-2", 6,  "2025.06 CET-6 第 1 套", 184.0, 191.0, 82.5, 80.0, 537.5),
    ("mock-demo-3", 2,  "2025.12 CET-6 第 1 套", 204.0, 208.5, 88.5, 86.0, 587.0)
]
for idx, (mid, d_ago, mtitle, ls, rs, ws, ts, tot) in enumerate(mock_totals):
    st = iso(d_ago, 9)
    ft = iso(d_ago, 11)
    cur.execute(
        """INSERT INTO mock_exam_sessions
        (id, level, mode, source_type, title, status, current_stage, listening_paper_id, reading_paper_id, wt_set_key, listening_score, reading_score, writing_score, translation_score, total_score, started_at, finished_at, total_duration_ms)
        VALUES (?, 'CET6', 'strict', 'official', ?, 'submitted', 'finished', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (mid, mtitle, papers[idx][0], reading_papers[idx][0], wt_sets[idx], ls, rs, ws, ts, tot, st, ft, 122 * 60 * 1000)
    )

# 5. 插入词汇背诵进度与近 12 天每日词汇 activity_log
words_sample = [
    ("sustainable", "mastered", 4), ("resilient", "mastered", 5), ("innovative", "familiar", 3),
    ("paradigm", "mastered", 4), ("mitigate", "learning", 2), ("ubiquitous", "familiar", 3),
    ("collaborate", "mastered", 5), ("accelerate", "mastered", 4), ("unprecedented", "familiar", 3),
    ("allocate", "learning", 1), ("coherent", "mastered", 4), ("empirical", "familiar", 3)
]
for w, st_val, reps in words_sample:
    cur.execute(
        "INSERT OR IGNORE INTO wordbook_progress (book_id, word, status, srs_ease, srs_interval_days, srs_reps, srs_due_at, last_reviewed_at) VALUES ('cet6_core', ?, ?, 2.5, 14, ?, ?, ?)",
        (w, st_val, reps, iso(-7, 12), iso(1, 20))
    )

for d_ago in range(0, 12):
    cur.execute(
        "INSERT INTO activity_log (kind, paper_id, started_at, duration_ms) VALUES ('vocab', NULL, ?, ?)",
        (iso(d_ago, 21), (14 + (d_ago % 5) * 4) * 60 * 1000)
    )

conn.commit()
conn.close()
print("Seeded rich stats data successfully.")
`
  const pyPath = join(TMP_USER_DATA, 'seed_stats.py')
  writeFileSync(pyPath, pyScript, 'utf8')
  execFileSync('python', [pyPath], { stdio: 'inherit' })
}

async function main() {
  mkdirSync(TEXTURES_DIR, { recursive: true })
  if (existsSync(TMP_USER_DATA)) {
    rmSync(TMP_USER_DATA, { recursive: true, force: true })
  }
  mkdirSync(TMP_USER_DATA, { recursive: true })

  if (existsSync(SEED_DB_PATH)) {
    copyFileSync(SEED_DB_PATH, join(TMP_USER_DATA, 'cet6.db'))
  }

  const layout = {
    capturedAt: new Date().toISOString(),
    logicalViewport: { width: TARGET_WIDTH, height: TARGET_HEIGHT },
    textures: {},
    elements: {}
  }

  // =========================================================================
  // Phase 1: 纯净真题库与 8 大核心界面截图
  // =========================================================================
  let { electronApp, page } = await launchApp()
  let cdp
  try {
    cdp = await setupWindowAndLightTheme(electronApp, page)

    // 1. library-light.png
    await page.waitForSelector('.paper-card', { timeout: 25000 })
    await waitSettle(page, 900)
    const libPath = join(TEXTURES_DIR, 'library-light.png')
    await captureCdpPng(cdp, libPath)
    const libDims = readPngDimensions(libPath)
    layout.textures['library-light.png'] = libDims
    console.log('[capture] 1. library-light.png', libDims)

    // 2. library-hero-card.png (首张真题卡片独立透明抠图 + bbox 记录)
    const heroCardPath = join(TEXTURES_DIR, 'library-hero-card.png')
    const heroCardMetrics = await captureHeroCardTransparent(cdp, page, heroCardPath, libDims.width)
    const heroCardDims = readPngDimensions(heroCardPath)
    layout.textures['library-hero-card.png'] = heroCardDims
    layout.elements['library-hero-card'] = {
      ...heroCardMetrics,
      parentTexture: 'library-light.png',
      parentSize: libDims
    }
    console.log('[capture] 2. library-hero-card.png', heroCardDims, heroCardMetrics.px)

    // 3. command-palette.png (真题库按 Ctrl+K 并输入 2025)
    await page.keyboard.press('Control+k')
    const cmdInput = page.locator('dialog[open] input').first()
    await cmdInput.waitFor({ state: 'visible', timeout: 10000 })
    await cmdInput.fill('2025')
    await waitSettle(page, 850)
    const cmdBox = await page.locator('dialog[open]').first().boundingBox()
    const cmdPath = join(TEXTURES_DIR, 'command-palette.png')
    await captureCdpPng(cdp, cmdPath)
    layout.textures['command-palette.png'] = readPngDimensions(cmdPath)
    if (cmdBox) {
      const s = heroCardMetrics.scale || 2
      layout.elements['command-palette-dialog'] = {
        css: { x: Math.round(cmdBox.x), y: Math.round(cmdBox.y), w: Math.round(cmdBox.width), h: Math.round(cmdBox.height) },
        px: { x: Math.round(cmdBox.x * s), y: Math.round(cmdBox.y * s), w: Math.round(cmdBox.width * s), h: Math.round(cmdBox.height * s) }
      }
    }
    console.log('[capture] 3. command-palette.png', layout.textures['command-palette.png'])
    await page.keyboard.press('Escape')
    await waitSettle(page, 500)

    // 4. player-studio.png (点击第一张听力真题的「自主练习」进入 Studio 暗场精听播放器)
    await page.locator('.paper-card').first().getByRole('button', { name: '自主练习' }).click()
    await page.waitForSelector('[data-surface="studio"]', { timeout: 15000 })
    // 等待波形解码/加载完成（「正在解析音频波形」消失）及原文句子渲染完毕
    await page.waitForFunction(() => {
      const h1 = document.querySelector('h1')
      const hasTitle = h1 && !h1.textContent?.includes('加载中')
      const bodyText = document.body.innerText || ''
      const waveLoading = bodyText.includes('正在解析音频波形')
      const hasSkeleton = document.querySelector('[aria-busy="true"]') !== null
      const hasEnglishTranscript = /[A-Za-z]{4,}\s+[A-Za-z]{3,}/.test(bodyText)
      return Boolean(hasTitle && !waveLoading && !hasSkeleton && hasEnglishTranscript)
    }, { timeout: 30000 })
    // 点击一句英文原文（「Many of us」或第 13 句），触发音频 seek 到正片段落并点亮声波已播进度与当前句高亮
    const sentenceTarget = page.locator('[data-surface="studio"]').getByText(/Many of us|Today we have invited/i).first()
    if (await sentenceTarget.count()) {
      await sentenceTarget.click().catch(() => {})
    }
    await waitSettle(page, 1200)
    const studioPath = join(TEXTURES_DIR, 'player-studio.png')
    await captureCdpPng(cdp, studioPath)
    layout.textures['player-studio.png'] = readPngDimensions(studioPath)
    console.log('[capture] 4. player-studio.png', layout.textures['player-studio.png'])

    // 返回真题库
    await page.getByRole('button', { name: '返回' }).first().click()
    await page.waitForSelector('nav[aria-label="主导航"]', { timeout: 15000 })
    await waitSettle(page, 700)

    // 5. reading-split.png (点击「阅读理解」进入第一套真题双栏作答，切换至 Section C1 仔细阅读呈现经典左文右题双栏)
    await page.locator('nav[aria-label="主导航"]').getByRole('button', { name: /阅读理解/ }).click()
    await page.waitForSelector('button:has-text("整卷精练")', { timeout: 20000 })
    await waitSettle(page, 600)
    await page.locator('button:has-text("整卷精练")').first().click()
    await page.waitForSelector('button:has-text("返回")', { timeout: 15000 })
    const c1Btn = page.getByRole('button', { name: /仔细阅读 1|C1/ }).first()
    if (await c1Btn.count()) {
      await c1Btn.click().catch(() => {})
    }
    await waitSettle(page, 1100)
    const readingPath = join(TEXTURES_DIR, 'reading-split.png')
    await captureCdpPng(cdp, readingPath)
    layout.textures['reading-split.png'] = readPngDimensions(readingPath)
    console.log('[capture] 5. reading-split.png', layout.textures['reading-split.png'])

    // 返回阅读列表
    await page.getByRole('button', { name: /返回/ }).first().click()
    await waitSettle(page, 600)

    // 6. writing-translation.png (点击「写作翻译」并点进第一套工作台)
    await page.locator('nav[aria-label="主导航"]').getByRole('button', { name: /写作翻译/ }).click()
    await page.waitForSelector('button:has-text("写作练习")', { timeout: 20000 })
    await waitSettle(page, 600)
    await page.locator('button:has-text("写作练习")').first().click()
    await page.waitForSelector('textarea', { timeout: 15000 })
    await page.locator('textarea').first().fill(
      'With the rapid advancement of digital technology, artificial intelligence has profoundly reshaped the landscape of modern education and workplace productivity.'
    )
    await waitSettle(page, 1000)
    const wtPath = join(TEXTURES_DIR, 'writing-translation.png')
    await captureCdpPng(cdp, wtPath)
    layout.textures['writing-translation.png'] = readPngDimensions(wtPath)
    console.log('[capture] 6. writing-translation.png', layout.textures['writing-translation.png'])

    // 返回写作翻译列表
    await page.getByRole('button', { name: /返回/ }).first().click()
    await waitSettle(page, 600)

    // 7. vocab-center.png (点击「词汇中心」展示考纲词书与背诵模式)
    await page.locator('nav[aria-label="主导航"]').getByRole('button', { name: /词汇中心/ }).click()
    await page.waitForSelector('text=每日词书背诵计划', { timeout: 20000 })
    await waitSettle(page, 1000)
    const vocabPath = join(TEXTURES_DIR, 'vocab-center.png')
    await captureCdpPng(cdp, vocabPath)
    layout.textures['vocab-center.png'] = readPngDimensions(vocabPath)
    console.log('[capture] 7. vocab-center.png', layout.textures['vocab-center.png'])

    // 8. mock-exam.png (点击「全真模考」展示 710 分全真模考中心)
    await page.locator('nav[aria-label="主导航"]').getByRole('button', { name: /全真模考/ }).click()
    await page.waitForSelector('text=710 分全真整卷模考中心', { timeout: 20000 })
    await waitSettle(page, 1000)
    const mockPath = join(TEXTURES_DIR, 'mock-exam.png')
    await captureCdpPng(cdp, mockPath)
    layout.textures['mock-exam.png'] = readPngDimensions(mockPath)
    console.log('[capture] 8. mock-exam.png', layout.textures['mock-exam.png'])
  } finally {
    await electronApp.close()
  }

  // =========================================================================
  // Phase 2: 注入临时库学习记录，采集饱满的 stats-radar.png
  // =========================================================================
  await seedRichStatsDatabase(join(TMP_USER_DATA, 'cet6.db'))
  const session2 = await launchApp()
  electronApp = session2.electronApp
  page = session2.page
  try {
    const cdp2 = await setupWindowAndLightTheme(electronApp, page)
    await page.locator('nav[aria-label="主导航"]').getByRole('button', { name: /学习统计/ }).click()
    await page.waitForSelector('text=四科能力雷达', { timeout: 20000 })
    await page.waitForFunction(() => document.querySelectorAll('canvas').length >= 3, { timeout: 15000 })
    await waitSettle(page, 1800)

    const statsPath = join(TEXTURES_DIR, 'stats-radar.png')
    await captureCdpPng(cdp2, statsPath)
    layout.textures['stats-radar.png'] = readPngDimensions(statsPath)
    console.log('[capture] 9. stats-radar.png', layout.textures['stats-radar.png'])
  } finally {
    await electronApp.close()
  }

  writeFileSync(LAYOUT_PATH, JSON.stringify(layout, null, 2) + '\n', 'utf8')
  console.log('[capture] Saved layout.json:', LAYOUT_PATH)
}

main().catch((err) => {
  console.error('[capture] Fatal error:', err)
  process.exit(1)
})
