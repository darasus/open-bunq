CREATE TABLE `counterparty` (
	`name` text PRIMARY KEY NOT NULL,
	`category` text DEFAULT 'other' NOT NULL,
	`source` text DEFAULT 'rule' NOT NULL,
	`updated_at` integer NOT NULL
);
