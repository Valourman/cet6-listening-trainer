import { ipcMain } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import { vocabRepo } from '../db/repositories/vocab.repository'
import { lookupWord } from '../services/vocab/dict.service'
import { guard } from '../utils/errors'
import type { VocabAddInput, VocabQuery, VocabReviewInput } from '../../shared/types/domain'

export function registerVocabIpc(): void {
  ipcMain.handle(IPC.VOCAB_ADD, (_e, input: VocabAddInput) => guard(() => vocabRepo.add(input)))

  ipcMain.handle(IPC.VOCAB_LIST, (_e, q?: VocabQuery) => guard(() => vocabRepo.list(q)))

  ipcMain.handle(IPC.VOCAB_LOOKUP, (_e, { word }: { word: string }) =>
    guard(() => lookupWord(word))
  )

  ipcMain.handle(IPC.VOCAB_REVIEW, (_e, input: VocabReviewInput) =>
    guard(() => vocabRepo.review(input))
  )

  ipcMain.handle(IPC.VOCAB_DELETE, (_e, { id }: { id: number }) =>
    guard(() => vocabRepo.delete(id))
  )
}
