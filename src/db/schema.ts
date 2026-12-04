import { boolean, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { RecordItem } from "@/lib/finance";

export const financeRecords = pgTable("finance_records", {
  userId: uuid("user_id").notNull(),
  entity: text("entity").notNull(),
  recordId: text("record_id").notNull(),
  payload: jsonb("payload").$type<RecordItem>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [primaryKey({ columns: [table.userId, table.entity, table.recordId] })]);

export const userApiKeys = pgTable("user_api_keys", {
  userId: uuid("user_id").notNull(),
  provider: text("provider").notNull(),
  encryptedKey: text("encrypted_key").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [primaryKey({ columns: [table.userId, table.provider] })]);

export const pushSubscriptions = pgTable("push_subscriptions", {
  userId: uuid("user_id").notNull(),
  endpoint: text("endpoint").notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [primaryKey({ columns: [table.userId, table.endpoint] })]);

export const notificationPreferences = pgTable("notification_preferences", {
  userId: uuid("user_id").primaryKey().notNull(),
  recurringEnabled: boolean("recurring_enabled").default(true).notNull(),
  digestEnabled: boolean("digest_enabled").default(true).notNull(),
  showAmounts: boolean("show_amounts").default(true).notNull(),
  reminderDaysBefore: integer("reminder_days_before").default(1).notNull(),
  currency: text("currency").default("USD").notNull(),
  timeZone: text("time_zone").default("UTC").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const notificationDispatches = pgTable("notification_dispatches", {
  userId: uuid("user_id").notNull(),
  kind: text("kind").notNull(),
  targetKey: text("target_key").notNull(),
  sentDate: text("sent_date").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [primaryKey({ columns: [table.userId, table.kind, table.targetKey, table.sentDate] })]);
