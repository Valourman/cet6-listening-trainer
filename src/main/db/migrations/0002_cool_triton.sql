CREATE TABLE `dictation_results` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`transcript_id` integer NOT NULL,
	`paper_id` integer NOT NULL,
	`section` text NOT NULL,
	`input_text` text NOT NULL,
	`score` real NOT NULL,
	`passed` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`transcript_id`) REFERENCES `transcripts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`paper_id`) REFERENCES `papers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_dictation_paper_section` ON `dictation_results` (`paper_id`,`section`);--> statement-breakpoint
CREATE INDEX `idx_dictation_transcript` ON `dictation_results` (`transcript_id`);