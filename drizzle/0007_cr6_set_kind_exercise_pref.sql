CREATE TABLE "user_exercise_pref" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"exercise_id" uuid NOT NULL,
	"weight_unit" text,
	"note" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	"client_updated_at" timestamp (3) with time zone NOT NULL,
	"deleted_at" timestamp (3) with time zone,
	CONSTRAINT "user_exercise_pref_id_user_id_unique" UNIQUE("id","user_id"),
	CONSTRAINT "user_exercise_pref_weight_unit_check" CHECK ("user_exercise_pref"."weight_unit" IS NULL OR "user_exercise_pref"."weight_unit" IN ('kg', 'lb')),
	CONSTRAINT "user_exercise_pref_note_check" CHECK ("user_exercise_pref"."note" IS NULL OR char_length("user_exercise_pref"."note") BETWEEN 1 AND 200)
);
--> statement-breakpoint
ALTER TABLE "set_record" DROP CONSTRAINT "set_record_set_kind_check";--> statement-breakpoint
ALTER TABLE "user_exercise_pref" ADD CONSTRAINT "user_exercise_pref_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_exercise_pref" ADD CONSTRAINT "user_exercise_pref_exercise_id_exercise_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercise"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_exercise_pref_user_exercise_active_idx" ON "user_exercise_pref" USING btree ("user_id","exercise_id") WHERE "user_exercise_pref"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "user_exercise_pref_user_id_updated_at_idx" ON "user_exercise_pref" USING btree ("user_id","updated_at");--> statement-breakpoint
ALTER TABLE "set_record" ADD CONSTRAINT "set_record_set_kind_check" CHECK ("set_record"."set_kind" IN ('normal', 'warmup', 'drop', 'failure'));