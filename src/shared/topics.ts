/**
 * 主题专项训练码表（主进程 / 渲染进程共享）。
 *
 * 本文件禁止 import electron 或 node:*，也不存放关键词词表。
 */

export const TOPIC_CODES = [
  'campus',
  'workplace',
  'tech',
  'environment',
  'health',
  'psychology',
  'business',
  'culture',
  'science',
  'society'
] as const

export type TopicCode = (typeof TOPIC_CODES)[number]

export const TOPIC_TITLES: Record<TopicCode, string> = {
  campus: '校园与学习',
  workplace: '职场与求职',
  tech: '科技与创新',
  environment: '环境与能源',
  health: '健康与医学',
  psychology: '心理与情绪',
  business: '经济与商业',
  culture: '文化与艺术',
  science: '科学与自然',
  society: '社会与城市'
}

export function isTopicCode(v: unknown): v is TopicCode {
  return typeof v === 'string' && (TOPIC_CODES as readonly string[]).includes(v)
}
