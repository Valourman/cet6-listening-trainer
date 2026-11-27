CREATE TABLE `reading_attempt_answers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`attempt_id` integer NOT NULL,
	`question_id` integer NOT NULL,
	`selected_label` text,
	`is_correct` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`attempt_id`) REFERENCES `reading_attempts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_id`) REFERENCES `reading_questions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_reading_attempt_answers_attempt` ON `reading_attempt_answers` (`attempt_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `reading_attempt_answers_unique` ON `reading_attempt_answers` (`attempt_id`,`question_id`);--> statement-breakpoint
CREATE TABLE `reading_attempts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`paper_id` integer NOT NULL,
	`scope` text DEFAULT 'full' NOT NULL,
	`mode` text DEFAULT 'practice' NOT NULL,
	`duration_ms` integer DEFAULT 0 NOT NULL,
	`total_count` integer NOT NULL,
	`correct_count` integer DEFAULT 0 NOT NULL,
	`scaled_score` real DEFAULT 0 NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text NOT NULL,
	FOREIGN KEY (`paper_id`) REFERENCES `reading_papers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_reading_attempts_paper` ON `reading_attempts` (`paper_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `reading_papers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`level` text NOT NULL,
	`year` integer NOT NULL,
	`month` integer NOT NULL,
	`set_no` integer DEFAULT 1 NOT NULL,
	`title` text NOT NULL,
	`question_count` integer DEFAULT 30 NOT NULL,
	`imported_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reading_papers_year_month_set_level_unique` ON `reading_papers` (`year`,`month`,`set_no`,`level`);--> statement-breakpoint
CREATE TABLE `reading_passages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`paper_id` integer NOT NULL,
	`section_code` text NOT NULL,
	`passage_type` text NOT NULL,
	`title` text,
	`paragraphs_json` text NOT NULL,
	`word_bank_json` text,
	FOREIGN KEY (`paper_id`) REFERENCES `reading_papers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_reading_passages_paper` ON `reading_passages` (`paper_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `reading_passages_paper_section_unique` ON `reading_passages` (`paper_id`,`section_code`);--> statement-breakpoint
CREATE TABLE `reading_questions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`paper_id` integer NOT NULL,
	`passage_id` integer NOT NULL,
	`q_no` integer NOT NULL,
	`stem` text DEFAULT '' NOT NULL,
	`stem_zh` text,
	`options_json` text,
	`answer_label` text NOT NULL,
	`locate_para` text,
	`explanation` text,
	FOREIGN KEY (`paper_id`) REFERENCES `reading_papers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`passage_id`) REFERENCES `reading_passages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_reading_questions_passage` ON `reading_questions` (`passage_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `reading_questions_paper_qno_unique` ON `reading_questions` (`paper_id`,`q_no`);