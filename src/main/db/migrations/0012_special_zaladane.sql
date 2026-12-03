CREATE TABLE `custom_wordbook_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`book_id` text NOT NULL,
	`word` text NOT NULL,
	`word_lower` text NOT NULL,
	`phonetic` text DEFAULT '' NOT NULL,
	`pos` text DEFAULT '' NOT NULL,
	`definition` text NOT NULL,
	`exam_freq` integer DEFAULT 0 NOT NULL,
	`example_en` text,
	`example_zh` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`book_id`) REFERENCES `custom_wordbooks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_custom_wb_entries_book_sort` ON `custom_wordbook_entries` (`book_id`,`sort_order`);--> statement-breakpoint
CREATE UNIQUE INDEX `custom_wb_entries_book_word_unique` ON `custom_wordbook_entries` (`book_id`,`word_lower`);--> statement-breakpoint
CREATE TABLE `custom_wordbooks` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`subtitle` text DEFAULT '' NOT NULL,
	`level` text DEFAULT 'CUSTOM' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
