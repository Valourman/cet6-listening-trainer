ALTER TABLE `questions` ADD `topic` text;--> statement-breakpoint
ALTER TABLE `questions` ADD `topic_source` text;--> statement-breakpoint
CREATE INDEX `idx_questions_topic` ON `questions` (`topic`);