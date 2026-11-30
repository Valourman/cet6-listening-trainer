import { ipcMain } from 'electron'
import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import { paperRepo } from '../db/repositories/paper.repository'
import { hydratePaperDetailAudio } from '../services/media/audio-resolver.service'
import { guard, ipcFail } from '../utils/errors'
import { parseOrFail } from './helpers'

/**
 * 试卷通道。三段式：① Zod 校验入参 → ② 调仓储 → ③ 结构化错误。
 * 注意 paper:detail 的返回体不含 answerLabel，答案只在交卷后出现。
 */

const detailInput = z.object({ paperId: z.number().int().positive() })

export function registerPaperIpc(): void {
  ipcMain.handle(IPC.PAPER_LIST, () => guard(() => paperRepo.list()))

  ipcMain.handle(IPC.PAPER_DETAIL, (_event, raw: unknown) =>
    guard(() => {
      const { paperId } = parseOrFail(detailInput, raw, 'paperId 必须为正整数')
      const detail = paperRepo.findDetail(paperId)
      if (!detail) ipcFail('NOT_FOUND', `试卷 ${paperId} 不存在`)
      return hydratePaperDetailAudio(detail, paperRepo.getAudioSourceMap([detail.paper.id]))
    })
  )
}
