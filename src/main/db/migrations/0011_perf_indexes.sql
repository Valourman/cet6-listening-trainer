CREATE INDEX IF NOT EXISTS `idx_attempts_status_started` ON `attempts` (`status`,`started_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_audio_assets_paper` ON `audio_assets` (`paper_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_reading_attempt_answers_question` ON `reading_attempt_answers` (`question_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_reading_attempts_started` ON `reading_attempts` (`started_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_transcripts_question` ON `transcripts` (`question_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_vocab_source_question` ON `vocab` (`source_question_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_wt_submissions_updated` ON `writing_translation_submissions` (`updated_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_wt_submissions_created` ON `writing_translation_submissions` (`created_at`);
