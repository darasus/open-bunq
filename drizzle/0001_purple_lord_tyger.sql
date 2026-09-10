CREATE TABLE `account` (
	`id` integer PRIMARY KEY NOT NULL,
	`user_id` integer NOT NULL,
	`type` text NOT NULL,
	`name` text NOT NULL,
	`iban` text,
	`currency` text NOT NULL,
	`balance_cents` integer NOT NULL,
	`status` text NOT NULL,
	`newest_payment_id` integer,
	`oldest_payment_id` integer,
	`backfill_done` integer DEFAULT false NOT NULL,
	`last_synced_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_account_status` ON `account` (`status`);--> statement-breakpoint
CREATE TABLE `bunq_context` (
	`id` integer PRIMARY KEY NOT NULL,
	`environment` text NOT NULL,
	`installation_id` integer,
	`device_id` integer,
	`user_id` integer,
	`session_expires_at` integer,
	`connected_at` integer,
	`last_synced_at` integer
);
--> statement-breakpoint
CREATE TABLE `sync_run` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	`status` text NOT NULL,
	`accounts_synced` integer DEFAULT 0 NOT NULL,
	`transactions_synced` integer DEFAULT 0 NOT NULL,
	`error` text
);
--> statement-breakpoint
CREATE TABLE `transaction` (
	`id` integer PRIMARY KEY NOT NULL,
	`account_id` integer NOT NULL,
	`amount_cents` integer NOT NULL,
	`currency` text NOT NULL,
	`balance_after_cents` integer,
	`description` text NOT NULL,
	`type` text NOT NULL,
	`sub_type` text,
	`merchant_reference` text,
	`counterparty_name` text NOT NULL,
	`counterparty_iban` text,
	`own_iban` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `account`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_transaction_account_created` ON `transaction` (`account_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_transaction_created` ON `transaction` (`created_at`);--> statement-breakpoint
CREATE INDEX `idx_transaction_counterparty` ON `transaction` (`counterparty_name`);