CREATE TABLE `category_rule` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`pattern` text NOT NULL,
	`match_type` text NOT NULL,
	`category` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_category_rule_match` ON `category_rule` (`match_type`,`pattern`);--> statement-breakpoint
ALTER TABLE `counterparty` ADD `rule_id` integer REFERENCES category_rule(id) ON DELETE SET NULL;