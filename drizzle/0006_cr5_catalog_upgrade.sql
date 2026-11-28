ALTER TABLE "exercise" DROP CONSTRAINT "exercise_name_check";--> statement-breakpoint
ALTER TABLE "exercise" DROP CONSTRAINT "exercise_name_th_check";--> statement-breakpoint
ALTER TABLE "exercise" DROP CONSTRAINT "exercise_equipment_check";--> statement-breakpoint
ALTER TABLE "session_exercise" DROP CONSTRAINT "session_exercise_name_check";--> statement-breakpoint
ALTER TABLE "exercise" ADD COLUMN "movement_pattern" text;--> statement-breakpoint
ALTER TABLE "exercise" ADD COLUMN "primary_muscles" text;--> statement-breakpoint
ALTER TABLE "exercise" ADD COLUMN "secondary_muscles" text;--> statement-breakpoint
ALTER TABLE "exercise" ADD COLUMN "popularity_rank" integer DEFAULT 50 NOT NULL;--> statement-breakpoint
ALTER TABLE "exercise" ADD COLUMN "default_unit" text;--> statement-breakpoint
ALTER TABLE "exercise" ADD COLUMN "parent_exercise_id" uuid;--> statement-breakpoint
ALTER TABLE "exercise" ADD CONSTRAINT "exercise_parent_exercise_id_fk" FOREIGN KEY ("parent_exercise_id") REFERENCES "public"."exercise"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "exercise_movement_pattern_idx" ON "exercise" USING btree ("movement_pattern");--> statement-breakpoint
ALTER TABLE "exercise" ADD CONSTRAINT "exercise_movement_pattern_check" CHECK ("exercise"."movement_pattern" IS NULL OR "exercise"."movement_pattern" IN ('squat', 'hip_hinge', 'glute_bridge', 'lunge_unilateral', 'horizontal_push', 'incline_push', 'vertical_push', 'horizontal_pull', 'vertical_pull', 'isolation_chest_fly', 'isolation_shoulder', 'isolation_arm_flexion', 'isolation_arm_extension', 'isolation_lower', 'core_stability'));--> statement-breakpoint
ALTER TABLE "exercise" ADD CONSTRAINT "exercise_popularity_rank_check" CHECK ("exercise"."popularity_rank" BETWEEN 0 AND 100);--> statement-breakpoint
ALTER TABLE "exercise" ADD CONSTRAINT "exercise_default_unit_check" CHECK ("exercise"."default_unit" IS NULL OR "exercise"."default_unit" IN ('kg', 'lb'));--> statement-breakpoint
ALTER TABLE "exercise" ADD CONSTRAINT "exercise_name_check" CHECK (char_length("exercise"."name") BETWEEN 1 AND 80);--> statement-breakpoint
ALTER TABLE "exercise" ADD CONSTRAINT "exercise_name_th_check" CHECK ("exercise"."name_th" IS NULL OR char_length("exercise"."name_th") BETWEEN 1 AND 80);--> statement-breakpoint
ALTER TABLE "exercise" ADD CONSTRAINT "exercise_equipment_check" CHECK ("exercise"."equipment" IS NULL OR "exercise"."equipment" IN ('barbell', 'dumbbell', 'kettlebell', 'machine', 'cable', 'smith_machine', 'band', 'bodyweight', 'other'));--> statement-breakpoint
ALTER TABLE "session_exercise" ADD CONSTRAINT "session_exercise_name_th_check" CHECK ("session_exercise"."exercise_name_th" IS NULL OR char_length("session_exercise"."exercise_name_th") BETWEEN 1 AND 80);--> statement-breakpoint
ALTER TABLE "session_exercise" ADD CONSTRAINT "session_exercise_name_check" CHECK (char_length("session_exercise"."exercise_name") BETWEEN 1 AND 80);