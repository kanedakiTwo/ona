ALTER TABLE "recipe_bases" ADD COLUMN "starts_with" text;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "base_bought" jsonb;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "base_home_made_only" boolean DEFAULT false NOT NULL;