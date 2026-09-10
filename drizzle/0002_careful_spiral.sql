ALTER TABLE `account` ADD `owner_kind` text DEFAULT 'person' NOT NULL;--> statement-breakpoint
ALTER TABLE `account` ADD `label` text DEFAULT 'personal' NOT NULL;--> statement-breakpoint
ALTER TABLE `account` ADD `label_overridden` integer DEFAULT false NOT NULL;