import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

export const appState = sqliteTable("app_state", {
  id: text("id").primaryKey(),
  payload: text("payload").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const stateHistory = sqliteTable("state_history", {
  revision: integer("revision").primaryKey(),
  payload: text("payload").notNull(),
  savedAt: integer("saved_at").notNull(),
});

export const stateBackups = sqliteTable("state_backups", {
  id: text("id").primaryKey(),
  label: text("label").notNull(),
  reason: text("reason").notNull(),
  appVersion: integer("app_version").notNull(),
  payload: text("payload").notNull(),
  imageManifest: text("image_manifest").notNull(),
  stats: text("stats").notNull(),
  createdAt: integer("created_at").notNull(),
});
