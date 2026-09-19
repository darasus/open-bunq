CREATE TABLE `category_budget` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`month` text NOT NULL,
	`scope_key` text NOT NULL,
	`currency` text NOT NULL,
	`category` text NOT NULL,
	`limit_cents` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_budget_month_scope_currency_category` ON `category_budget` (`month`,`scope_key`,`currency`,`category`);