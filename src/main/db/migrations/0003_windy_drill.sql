CREATE TABLE `drill_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`filter_json` text NOT NULL,
	`total_count` integer NOT NULL,
	`correct_count` integer DEFAULT 0 NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text
);
--> statement-breakpoint
CREATE TABLE `drill_answers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`session_id` text NOT NULL,
	`question_id` integer NOT NULL,
	`selected_label` text,
	`is_correct` integer,
	`answered_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `drill_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_drill_sessions_started` ON `drill_sessions` (`started_at`);--> statement-breakpoint
CREATE INDEX `idx_drill_answers_session` ON `drill_answers` (`session_id`);--> statement-breakpoint
CREATE INDEX `idx_drill_answers_question` ON `drill_answers` (`question_id`);
