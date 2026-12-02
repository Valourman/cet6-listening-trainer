import { useEffect, useId } from 'react'
import { useAnnotationStore } from '../stores/annotation.store'

/**
 * 在组件生命周期内向圈点画笔 Store 注册作用域上下文 key。
 * 当 key 为空或组件卸载时自动注销，多个上下文按 priority 最大且后注册优先自动切换。
 */
export function useAnnotationContext(
  key: string | null | undefined,
  priority: number = 10
): void {
  const token = useId()

  useEffect(() => {
    if (!key) return
    const { registerContext, unregisterContext } = useAnnotationStore.getState()
    registerContext(token, key, priority)
    return () => {
      unregisterContext(token)
    }
  }, [token, key, priority])
}
