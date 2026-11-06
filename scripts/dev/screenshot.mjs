/**
 * 界面截图工具：启动构建产物，用 CDP 抓图，供视觉验收使用。
 *
 * 用法：
 *   npm run build
 *   node scripts/dev/screenshot.mjs out.png [等待毫秒] [可选：截图前执行的 JS]
 *
 * 例：进播放页再截图
 *   node scripts/dev/screenshot.mjs p.png 3500 "document.querySelectorAll('main button')[0]?.click()"
 *
 * 注意：必须先构建，它跑的是 out/ 里的产物，不是 dev server。
 */
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const out = process.argv[2] ?? 'shot.png'
const waitMs = Number(process.argv[3] ?? 2500)
const PORT = 9333

const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE

const child = spawn('node_modules/electron/dist/electron.exe', ['.', `--remote-debugging-port=${PORT}`], {
  env,
  stdio: 'ignore'
})

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function findTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`)
      const list = await res.json()
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
      if (page) return page
    } catch {
      /* 还没起来 */
    }
    await sleep(250)
  }
  throw new Error('CDP target 未就绪')
}

try {
  const target = await findTarget()
  await sleep(waitMs)

  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })

  let id = 0
  const pending = new Map()
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data)
    const cb = pending.get(msg.id)
    if (cb) {
      pending.delete(msg.id)
      cb(msg)
    }
  })

  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const myId = ++id
      pending.set(myId, resolve)
      ws.send(JSON.stringify({ id: myId, method, params }))
    })

  await send('Page.enable')
  await send('Runtime.enable')

  const script = process.argv[4]
  if (script) {
    await send('Runtime.evaluate', { expression: script, awaitPromise: true })
    await sleep(2500)
  }

  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  if (!shot.result?.data) throw new Error('截图失败: ' + JSON.stringify(shot).slice(0, 300))
  writeFileSync(out, Buffer.from(shot.result.data, 'base64'))
  console.log('OK', out)
  ws.close()
} finally {
  child.kill()
  await sleep(400)
}
