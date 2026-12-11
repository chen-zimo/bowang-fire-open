CREATE TABLE `state_backups` (
	`id` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`reason` text NOT NULL,
	`app_version` integer NOT NULL,
	`payload` text NOT NULL,
	`image_manifest` text NOT NULL,
	`stats` text NOT NULL,
	`created_at` integer NOT NULL
);
