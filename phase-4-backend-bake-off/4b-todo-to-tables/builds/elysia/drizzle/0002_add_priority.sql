CREATE TYPE "public"."priority" AS ENUM('low', 'normal', 'high');--> statement-breakpoint
ALTER TABLE "todos" ADD COLUMN "priority" "priority" DEFAULT 'normal' NOT NULL;