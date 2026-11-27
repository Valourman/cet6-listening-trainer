CREATE TABLE `wordbook_progress` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`book_id` text NOT NULL,
	`word` text NOT NULL,
	`status` text DEFAULT 'learning' NOT NULL,
	`srs_ease` real DEFAULT 2.5 NOT NULL,
	`srs_interval_days` integer DEFAULT 0 NOT NULL,
	`srs_reps` integer DEFAULT 0 NOT NULL,
	`srs_due_at` text,
	`last_reviewed_at` text
);
--> statement-breakpoint
CREATE INDEX `idx_wb_due` ON `wordbook_progress` (`book_id`,`srs_due_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `wb_progress_book_word_unique` ON `wordbook_progress` (`book_id`,`word`);
