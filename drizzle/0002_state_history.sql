CREATE TABLE `state_history` (
	`revision` integer PRIMARY KEY NOT NULL,
	`payload` text NOT NULL,
	`saved_at` integer NOT NULL
);
