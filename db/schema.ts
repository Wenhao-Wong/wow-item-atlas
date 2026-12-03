import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
export const entries = sqliteTable("entries", {
  key: text("key").primaryKey(),
  owner: text("owner").notNull(),
  itemId: text("item_id").notNull(),
  name: text("name").notNull(),
  payload: text("payload").notNull(),
  revision: integer("revision").notNull(),
  updatedAt: text("updated_at").notNull(),
});
export const revisions = sqliteTable("revisions", {
  id: text("id").primaryKey(),
  owner: text("owner").notNull(),
  itemId: text("item_id").notNull(),
  revision: integer("revision").notNull(),
  payload: text("payload").notNull(),
  note: text("note").notNull(),
  actor: text("actor").notNull(),
  createdAt: text("created_at").notNull(),
});
