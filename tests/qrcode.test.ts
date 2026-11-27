import { describe, expect, it } from 'vitest'
import { generateQrMatrix } from '../src/renderer/src/lib/qrcode'

describe('QR Code 矩阵生成器', () => {
  it('能为局域网扫码 URL 生成合法的方阵并包含三个定位角标', () => {
    const url = 'http://192.168.1.105:54321/upload?token=0123456789abcdef0123456789abcdef'
    const matrix = generateQrMatrix(url)
    const n = matrix.length

    expect(n).toBeGreaterThanOrEqual(29)
    expect((n - 21) % 4).toBe(0)
    expect(matrix.every((row) => row.length === n)).toBe(true)

    // 左上角 7x7 定位框外框与中心 3x3 必为暗模块
    expect(matrix[0]![0]).toBe(true)
    expect(matrix[6]![6]).toBe(true)
    expect(matrix[3]![3]).toBe(true)
    expect(matrix[1]![1]).toBe(false)

    // 右上角与左下角定位框中心必为暗模块
    expect(matrix[3]![n - 4]).toBe(true)
    expect(matrix[n - 4]![3]).toBe(true)
  })
})
