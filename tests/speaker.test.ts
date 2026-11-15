import { describe, expect, it } from 'vitest'
import {
  normalizeSpeakerRole,
  resolveSpeaker
} from '../src/renderer/src/components/transcript/speaker'

describe('speaker parsing and normalization', () => {
  describe('normalizeSpeakerRole', () => {
    it('should_return_null_when_speaker_is_empty_or_null', () => {
      expect(normalizeSpeakerRole(null)).toBeNull()
      expect(normalizeSpeakerRole(undefined)).toBeNull()
      expect(normalizeSpeakerRole('')).toBeNull()
      expect(normalizeSpeakerRole('   ')).toBeNull()
    })

    it('should_return_male_when_given_male_tokens', () => {
      expect(normalizeSpeakerRole('M')).toEqual({ role: 'male', label: '男声' })
      expect(normalizeSpeakerRole('m')).toEqual({ role: 'male', label: '男声' })
      expect(normalizeSpeakerRole('Man')).toEqual({ role: 'male', label: '男声' })
      expect(normalizeSpeakerRole('MAN')).toEqual({ role: 'male', label: '男声' })
      expect(normalizeSpeakerRole('Male')).toEqual({ role: 'male', label: '男声' })
      expect(normalizeSpeakerRole('男')).toEqual({ role: 'male', label: '男声' })
      expect(normalizeSpeakerRole('男声')).toEqual({ role: 'male', label: '男声' })
    })

    it('should_return_female_when_given_female_tokens', () => {
      expect(normalizeSpeakerRole('W')).toEqual({ role: 'female', label: '女声' })
      expect(normalizeSpeakerRole('w')).toEqual({ role: 'female', label: '女声' })
      expect(normalizeSpeakerRole('Woman')).toEqual({ role: 'female', label: '女声' })
      expect(normalizeSpeakerRole('WOMAN')).toEqual({ role: 'female', label: '女声' })
      expect(normalizeSpeakerRole('Female')).toEqual({ role: 'female', label: '女声' })
      expect(normalizeSpeakerRole('女')).toEqual({ role: 'female', label: '女声' })
      expect(normalizeSpeakerRole('女声')).toEqual({ role: 'female', label: '女声' })
    })

    it('should_return_narrator_when_given_narrator', () => {
      expect(normalizeSpeakerRole('Narrator')).toEqual({ role: 'narrator', label: '旁白' })
      expect(normalizeSpeakerRole('NARRATOR')).toEqual({ role: 'narrator', label: '旁白' })
      expect(normalizeSpeakerRole('旁白')).toEqual({ role: 'narrator', label: '旁白' })
    })

    it('should_return_other_when_given_letters_or_custom_names', () => {
      expect(normalizeSpeakerRole('A')).toEqual({ role: 'other', label: '说话人 A' })
      expect(normalizeSpeakerRole('B')).toEqual({ role: 'other', label: '说话人 B' })
      expect(normalizeSpeakerRole('David')).toEqual({ role: 'other', label: 'David' })
    })
  })

  describe('resolveSpeaker', () => {
    it('should_use_metadata_speaker_when_present', () => {
      const res = resolveSpeaker('M', 'Hello world')
      expect(res.speaker).toEqual({ role: 'male', label: '男声' })
      expect(res.cleanText).toBe('Hello world')
    })

    it('should_strip_prefix_when_text_starts_with_prefix', () => {
      const res = resolveSpeaker('W', 'W: Nice to meet you.')
      expect(res.speaker).toEqual({ role: 'female', label: '女声' })
      expect(res.cleanText).toBe('Nice to meet you.')
    })

    it('should_infer_speaker_from_text_prefix_when_speaker_is_null', () => {
      const res = resolveSpeaker(null, 'M: Hi Sarah.')
      expect(res.speaker).toEqual({ role: 'male', label: '男声' })
      expect(res.cleanText).toBe('Hi Sarah.')
    })

    it('should_infer_female_speaker_from_chinese_colon_prefix_when_speaker_is_null', () => {
      const res = resolveSpeaker(null, 'Woman：Good morning.')
      expect(res.speaker).toEqual({ role: 'female', label: '女声' })
      expect(res.cleanText).toBe('Good morning.')
    })

    it('should_leave_text_unchanged_when_no_speaker_and_no_prefix', () => {
      const res = resolveSpeaker(null, 'Directions: In this section...')
      expect(res.speaker).toBeNull()
      expect(res.cleanText).toBe('Directions: In this section...')
    })

    it('should_handle_whitespace_and_mixed_case_prefixes', () => {
      const res1 = resolveSpeaker(null, 'm :  what time is it?')
      expect(res1.speaker).toEqual({ role: 'male', label: '男声' })
      expect(res1.cleanText).toBe('what time is it?')

      const res2 = resolveSpeaker(null, 'w ：  it is five oclock.')
      expect(res2.speaker).toEqual({ role: 'female', label: '女声' })
      expect(res2.cleanText).toBe('it is five oclock.')
    })
  })
})
