CREATE TABLE IF NOT EXISTS `reading_wrong_book` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`question_id` integer NOT NULL,
	`wrong_count` integer DEFAULT 1 NOT NULL,
	`last_selected_label` text,
	`last_wrong_at` text NOT NULL,
	`source` text DEFAULT 'reading' NOT NULL,
	`mastered` integer DEFAULT 0 NOT NULL,
	`review_count` integer DEFAULT 0 NOT NULL,
	`note` text,
	`tags` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`question_id`) REFERENCES `reading_questions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `reading_wrong_book_question_id_unique` ON `reading_wrong_book` (`question_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_reading_wrongbook_view` ON `reading_wrong_book` (`mastered`,`last_wrong_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `wt_review_book` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`submission_id` integer NOT NULL,
	`status` integer DEFAULT 0 NOT NULL,
	`note` text,
	`tags` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`submission_id`) REFERENCES `writing_translation_submissions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `wt_review_book_submission_id_unique` ON `wt_review_book` (`submission_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_wt_review_book_status` ON `wt_review_book` (`status`,`updated_at`);
--> statement-breakpoint
INSERT OR IGNORE INTO `reading_wrong_book` (
	`question_id`,
	`wrong_count`,
	`last_selected_label`,
	`last_wrong_at`,
	`source`,
	`mastered`,
	`review_count`,
	`note`,
	`tags`,
	`updated_at`
)
SELECT
	agg.question_id,
	agg.wrong_count,
	(
		SELECT raa2.selected_label
		  FROM reading_attempt_answers raa2
		  JOIN reading_attempts ra2 ON ra2.id = raa2.attempt_id
		 WHERE raa2.question_id = agg.question_id
		   AND raa2.is_correct = 0
		   AND raa2.selected_label IS NOT NULL
		 ORDER BY ra2.finished_at DESC, raa2.id DESC
		 LIMIT 1
	) AS last_selected_label,
	agg.last_wrong_at,
	COALESCE(
		(
			SELECT CASE WHEN ra2.mode = 'mock' THEN 'mock' ELSE 'reading' END
			  FROM reading_attempt_answers raa2
			  JOIN reading_attempts ra2 ON ra2.id = raa2.attempt_id
			 WHERE raa2.question_id = agg.question_id
			   AND raa2.is_correct = 0
			   AND raa2.selected_label IS NOT NULL
			 ORDER BY ra2.finished_at DESC, raa2.id DESC
			 LIMIT 1
		),
		'reading'
	) AS source,
	0 AS mastered,
	0 AS review_count,
	NULL AS note,
	NULL AS tags,
	agg.last_wrong_at AS updated_at
FROM (
	SELECT
		raa.question_id AS question_id,
		COUNT(*) AS wrong_count,
		MAX(ra.finished_at) AS last_wrong_at
	FROM reading_attempt_answers raa
	JOIN reading_attempts ra ON ra.id = raa.attempt_id
	WHERE raa.is_correct = 0
	  AND raa.selected_label IS NOT NULL
	GROUP BY raa.question_id
) agg;
