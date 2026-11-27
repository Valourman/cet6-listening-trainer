CREATE TABLE `mock_exam_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`level` text NOT NULL,
	`mode` text DEFAULT 'strict' NOT NULL,
	`source_type` text DEFAULT 'official' NOT NULL,
	`title` text NOT NULL,
	`status` text DEFAULT 'in_progress' NOT NULL,
	`current_stage` text DEFAULT 'writing' NOT NULL,
	`listening_paper_id` integer NOT NULL,
	`reading_paper_id` integer NOT NULL,
	`wt_set_key` text NOT NULL,
	`draft_json` text,
	`listening_attempt_id` integer,
	`reading_attempt_id` integer,
	`writing_submission_id` integer,
	`translation_submission_id` integer,
	`listening_score` real,
	`reading_score` real,
	`writing_score` real,
	`translation_score` real,
	`total_score` real,
	`started_at` text NOT NULL,
	`finished_at` text,
	`total_duration_ms` integer,
	FOREIGN KEY (`listening_paper_id`) REFERENCES `papers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`reading_paper_id`) REFERENCES `reading_papers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_mock_sessions_status_started` ON `mock_exam_sessions` (`status`,`started_at`);