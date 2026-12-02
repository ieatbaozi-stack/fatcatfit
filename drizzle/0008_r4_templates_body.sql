CREATE TABLE "body_measurement" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"body_entry_id" uuid NOT NULL,
	"site" text NOT NULL,
	"value_m" double precision NOT NULL,
	"value_input" double precision NOT NULL,
	"value_unit" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	"client_updated_at" timestamp (3) with time zone NOT NULL,
	"deleted_at" timestamp (3) with time zone,
	CONSTRAINT "body_measurement_site_check" CHECK ("body_measurement"."site" IN ('waist', 'chest', 'hip', 'arm', 'thigh', 'neck')),
	CONSTRAINT "body_measurement_value_unit_check" CHECK ("body_measurement"."value_unit" IN ('cm', 'in')),
	CONSTRAINT "body_measurement_value_range_check" CHECK (("body_measurement"."value_unit" = 'cm' AND "body_measurement"."value_input" BETWEEN 10 AND 300) OR ("body_measurement"."value_unit" = 'in' AND "body_measurement"."value_input" BETWEEN 4 AND 120))
);
--> statement-breakpoint
CREATE TABLE "template_exercise" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"exercise_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"set_count" integer NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	"client_updated_at" timestamp (3) with time zone NOT NULL,
	"deleted_at" timestamp (3) with time zone,
	CONSTRAINT "template_exercise_position_check" CHECK ("template_exercise"."position" BETWEEN 0 AND 1000),
	CONSTRAINT "template_exercise_set_count_check" CHECK ("template_exercise"."set_count" BETWEEN 1 AND 100)
);
--> statement-breakpoint
CREATE TABLE "workout_template" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"last_used_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	"client_updated_at" timestamp (3) with time zone NOT NULL,
	"deleted_at" timestamp (3) with time zone,
	CONSTRAINT "workout_template_id_user_id_unique" UNIQUE("id","user_id"),
	CONSTRAINT "workout_template_name_check" CHECK (char_length("workout_template"."name") BETWEEN 1 AND 80)
);
--> statement-breakpoint
ALTER TABLE "body_entry" ADD COLUMN "body_fat_pct" double precision;--> statement-breakpoint
ALTER TABLE "body_entry" ADD COLUMN "muscle_kg" double precision;--> statement-breakpoint
ALTER TABLE "body_entry" ADD COLUMN "muscle_input" double precision;--> statement-breakpoint
ALTER TABLE "body_measurement" ADD CONSTRAINT "body_measurement_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "body_measurement" ADD CONSTRAINT "body_measurement_body_entry_user_fk" FOREIGN KEY ("body_entry_id","user_id") REFERENCES "public"."body_entry"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_exercise" ADD CONSTRAINT "template_exercise_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_exercise" ADD CONSTRAINT "template_exercise_exercise_id_exercise_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercise"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_exercise" ADD CONSTRAINT "template_exercise_template_user_fk" FOREIGN KEY ("template_id","user_id") REFERENCES "public"."workout_template"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_template" ADD CONSTRAINT "workout_template_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "body_measurement_entry_site_active_idx" ON "body_measurement" USING btree ("body_entry_id","site") WHERE "body_measurement"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "body_measurement_user_id_updated_at_idx" ON "body_measurement" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "body_measurement_body_entry_id_idx" ON "body_measurement" USING btree ("body_entry_id");--> statement-breakpoint
CREATE INDEX "template_exercise_user_id_updated_at_idx" ON "template_exercise" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "template_exercise_template_id_idx" ON "template_exercise" USING btree ("template_id");--> statement-breakpoint
CREATE INDEX "workout_template_user_id_updated_at_idx" ON "workout_template" USING btree ("user_id","updated_at");--> statement-breakpoint
ALTER TABLE "body_entry" ADD CONSTRAINT "body_entry_weight_range_check" CHECK (("body_entry"."weight_unit" = 'kg' AND "body_entry"."weight_input" BETWEEN 20 AND 500) OR ("body_entry"."weight_unit" = 'lb' AND "body_entry"."weight_input" BETWEEN 44 AND 1103));--> statement-breakpoint
ALTER TABLE "body_entry" ADD CONSTRAINT "body_entry_body_fat_pct_check" CHECK ("body_entry"."body_fat_pct" IS NULL OR "body_entry"."body_fat_pct" BETWEEN 1 AND 75);--> statement-breakpoint
ALTER TABLE "body_entry" ADD CONSTRAINT "body_entry_muscle_pair_check" CHECK (("body_entry"."muscle_kg" IS NULL AND "body_entry"."muscle_input" IS NULL) OR ("body_entry"."muscle_kg" IS NOT NULL AND "body_entry"."muscle_input" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "body_entry" ADD CONSTRAINT "body_entry_muscle_range_check" CHECK ("body_entry"."muscle_input" IS NULL OR ("body_entry"."weight_unit" = 'kg' AND "body_entry"."muscle_input" BETWEEN 1 AND 300) OR ("body_entry"."weight_unit" = 'lb' AND "body_entry"."muscle_input" BETWEEN 2 AND 660));--> statement-breakpoint
ALTER TABLE "body_entry" ADD CONSTRAINT "body_entry_local_date_check" CHECK ("body_entry"."local_date" >= '1920-01-01');