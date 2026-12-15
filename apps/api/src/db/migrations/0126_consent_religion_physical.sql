ALTER TABLE "users" ADD COLUMN "religion_consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "religion_consent_version" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "religion_consent_withdrawn_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "physical_consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "physical_consent_version" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "physical_consent_withdrawn_at" timestamp with time zone;