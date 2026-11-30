import { safeStorage } from 'electron'

/**
 * 跨环境安全的敏感数据加解密工具。
 * 生产环境优先走 Electron safeStorage（绑定系统 Keychain / DPAPI）；
 * 测试或不支持环境退化为 base64 编解码，保证单测与无头环境不崩。
 */
export function encryptSecret(plainText: string): string {
  if (!plainText) return ''
  try {
    if (
      typeof safeStorage !== 'undefined' &&
      safeStorage.isEncryptionAvailable &&
      safeStorage.isEncryptionAvailable()
    ) {
      const encrypted = safeStorage.encryptString(plainText)
      return 'enc:' + encrypted.toString('base64')
    }
  } catch (err) {
    console.warn('[secure-storage] safeStorage 加密失败，退化为 base64:', err)
  }
  return 'b64:' + Buffer.from(plainText, 'utf8').toString('base64')
}

export function decryptSecret(cipherText: string): string {
  if (!cipherText) return ''
  try {
    if (cipherText.startsWith('enc:')) {
      if (
        typeof safeStorage === 'undefined' ||
        !safeStorage.isEncryptionAvailable?.() ||
        !safeStorage.decryptString
      ) {
        console.warn('[secure-storage] 当前环境 safeStorage 不可用，无法解密 enc: 密文，按空值处理')
        return ''
      }
      const buf = Buffer.from(cipherText.slice(4), 'base64')
      return safeStorage.decryptString(buf)
    } else if (cipherText.startsWith('b64:')) {
      return Buffer.from(cipherText.slice(4), 'base64').toString('utf8')
    }
  } catch (err) {
    console.warn('[secure-storage] 解密失败:', err)
    return ''
  }
  // 无 enc:/b64: 前缀：不是本工具产出的密文（历史明文、被篡改、或跨机器拷贝的
  // safeStorage 密文）。一律按「解不出来」处理，绝不原样回传给调用方当密钥用。
  console.warn('[secure-storage] 密文缺少 enc:/b64: 前缀，按空值处理')
  return ''
}

export type SecretStorageMode = 'safeStorage' | 'fallback_base64' | 'none'

export function getSecretStorageMode(cipherText: string | null | undefined): SecretStorageMode {
  if (!cipherText) return 'none'
  if (cipherText.startsWith('enc:')) return 'safeStorage'
  if (cipherText.startsWith('b64:')) return 'fallback_base64'
  return 'none'
}

export function maskApiKey(apiKey: string): string {
  if (!apiKey) return ''
  const trimmed = apiKey.trim()
  if (trimmed.length <= 8) return '********'
  const prefix = trimmed.slice(0, 3)
  const suffix = trimmed.slice(-4)
  return prefix + '****' + suffix
}
