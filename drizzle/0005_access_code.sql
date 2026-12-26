ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "code_hash" text;--> statement-breakpoint
CREATE UNIQUE INDEX "users_code_hash_key" ON "users" USING btree ("code_hash");