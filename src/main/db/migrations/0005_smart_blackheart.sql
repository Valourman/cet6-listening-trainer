CREATE TABLE `writing_translation_submissions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`set_key` text NOT NULL,
	`task_type` text NOT NULL,
	`content` text NOT NULL,
	`word_count` integer DEFAULT 0 NOT NULL,
	`duration_ms` integer DEFAULT 0 NOT NULL,
	`ai_feedback` text,
	`ai_score` real,
	`ai_model` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_wt_submissions_set_task` ON `writing_translation_submissions` (`set_key`,`task_type`,`updated_at`);