CREATE TABLE `entries` (
	`key` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`item_id` text NOT NULL,
	`name` text NOT NULL,
	`payload` text NOT NULL,
	`revision` integer NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`item_id` text NOT NULL,
	`revision` integer NOT NULL,
	`payload` text NOT NULL,
	`note` text NOT NULL,
	`actor` text NOT NULL,
	`created_at` text NOT NULL
);
