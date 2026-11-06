CREATE TABLE `activity_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`paper_id` integer,
	`started_at` text NOT NULL,
	`duration_ms` integer NOT NULL,
	FOREIGN KEY (`paper_id`) REFERENCES `papers`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_activity_time` ON `activity_log` (`started_at`);--> statement-breakpoint
CREATE TABLE `ai_analyses` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`target_type` text NOT NULL,
	`target_id` integer NOT NULL,
	`prompt_version` text NOT NULL,
	`model` text NOT NULL,
	`content` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ai_analyses_target_prompt_model_unique` ON `ai_analyses` (`target_type`,`target_id`,`prompt_version`,`model`);--> statement-breakpoint
CREATE TABLE `attempt_answers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`attempt_id` integer NOT NULL,
	`question_id` integer NOT NULL,
	`selected_label` text,
	`is_correct` integer,
	`time_spent_ms` integer,
	`flagged` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`attempt_id`) REFERENCES `attempts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_answers_attempt` ON `attempt_answers` (`attempt_id`);--> statement-breakpoint
CREATE INDEX `idx_answers_question` ON `attempt_answers` (`question_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `attempt_answers_attempt_id_question_id_unique` ON `attempt_answers` (`attempt_id`,`question_id`);--> statement-breakpoint
CREATE TABLE `attempts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`paper_id` integer NOT NULL,
	`mode` text NOT NULL,
	`status` text DEFAULT 'in_progress' NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text,
	`duration_ms` integer,
	`total_count` integer NOT NULL,
	`correct_count` integer DEFAULT 0 NOT NULL,
	`scaled_score` real,
	FOREIGN KEY (`paper_id`) REFERENCES `papers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_attempts_paper` ON `attempts` (`paper_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `audio_assets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`paper_id` integer NOT NULL,
	`file_path` text NOT NULL,
	`format` text NOT NULL,
	`duration_ms` integer NOT NULL,
	`sample_rate` integer,
	`channels` integer,
	`byte_size` integer,
	`checksum` text,
	`peaks` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`paper_id`) REFERENCES `papers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `options` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`question_id` integer NOT NULL,
	`label` text NOT NULL,
	`content` text NOT NULL,
	FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_options_question` ON `options` (`question_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `options_question_id_label_unique` ON `options` (`question_id`,`label`);--> statement-breakpoint
CREATE TABLE `papers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`year` integer NOT NULL,
	`month` integer NOT NULL,
	`set_no` integer DEFAULT 1 NOT NULL,
	`title` text NOT NULL,
	`level` text DEFAULT 'CET6' NOT NULL,
	`total_questions` integer DEFAULT 25 NOT NULL,
	`duration_ms` integer,
	`source_url` text,
	`imported_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `papers_year_month_set_no_level_unique` ON `papers` (`year`,`month`,`set_no`,`level`);--> statement-breakpoint
CREATE TABLE `questions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`paper_id` integer NOT NULL,
	`section` text NOT NULL,
	`q_no` integer NOT NULL,
	`type` text NOT NULL,
	`stem` text,
	`stem_source` text,
	`audio_start_ms` integer,
	`audio_end_ms` integer,
	`answer_label` text NOT NULL,
	`explanation` text,
	`difficulty` integer,
	FOREIGN KEY (`paper_id`) REFERENCES `papers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_questions_paper` ON `questions` (`paper_id`,`q_no`);--> statement-breakpoint
CREATE UNIQUE INDEX `questions_paper_id_q_no_unique` ON `questions` (`paper_id`,`q_no`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `transcripts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`paper_id` integer NOT NULL,
	`section` text NOT NULL,
	`seq` integer NOT NULL,
	`speaker` text,
	`text_en` text NOT NULL,
	`text_zh` text,
	`start_ms` integer NOT NULL,
	`end_ms` integer NOT NULL,
	`question_id` integer,
	FOREIGN KEY (`paper_id`) REFERENCES `papers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_transcripts_seq` ON `transcripts` (`paper_id`,`seq`);--> statement-breakpoint
CREATE INDEX `idx_transcripts_time` ON `transcripts` (`paper_id`,`start_ms`);--> statement-breakpoint
CREATE TABLE `vocab` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`word` text NOT NULL,
	`phonetic` text,
	`definition` text NOT NULL,
	`source_question_id` integer,
	`srs_ease` real DEFAULT 2.5 NOT NULL,
	`srs_interval_days` integer DEFAULT 0 NOT NULL,
	`srs_reps` integer DEFAULT 0 NOT NULL,
	`srs_due_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`source_question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `vocab_word_unique` ON `vocab` (`word`);--> statement-breakpoint
CREATE INDEX `idx_vocab_due` ON `vocab` (`srs_due_at`);--> statement-breakpoint
CREATE TABLE `wrong_book` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`question_id` integer NOT NULL,
	`wrong_count` integer DEFAULT 1 NOT NULL,
	`last_wrong_at` text NOT NULL,
	`mastered` integer DEFAULT 0 NOT NULL,
	`note` text,
	`tags` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `wrong_book_question_id_unique` ON `wrong_book` (`question_id`);--> statement-breakpoint
CREATE INDEX `idx_wrongbook_view` ON `wrong_book` (`mastered`,`last_wrong_at`);