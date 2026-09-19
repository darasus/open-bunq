CREATE TABLE `financial_brief` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`month` text NOT NULL,
	`scope_label` text NOT NULL,
	`created_at` integer NOT NULL,
	`model` text NOT NULL,
	`snapshot` text NOT NULL,
	`narrative` text NOT NULL,
	`evidence` text NOT NULL
);
