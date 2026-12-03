CREATE TABLE "answer_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"seq" bigserial NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" text NOT NULL,
	"ts" bigint NOT NULL,
	"mode" text NOT NULL,
	"op" text,
	"a" integer,
	"b" integer,
	"expression" text,
	"numbers_count" smallint,
	"correct_answer" integer NOT NULL,
	"given_answer" text,
	"correct" boolean NOT NULL,
	"skipped" boolean NOT NULL,
	"ms" integer NOT NULL,
	"ms_capped" integer NOT NULL,
	"at_pace" boolean NOT NULL,
	"pace_at_time" integer,
	"fast_limit_at_time" integer,
	"level" smallint,
	"device" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"user_id" uuid NOT NULL,
	"id" text NOT NULL,
	"start" bigint NOT NULL,
	"last_answer_at" bigint NOT NULL,
	"closed" boolean DEFAULT false NOT NULL,
	"data" jsonb NOT NULL,
	"server_updated_at" bigint NOT NULL,
	CONSTRAINT "sessions_user_id_id_pk" PRIMARY KEY("user_id","id")
);
--> statement-breakpoint
CREATE TABLE "user_state" (
	"user_id" uuid NOT NULL,
	"doc" text NOT NULL,
	"data" jsonb NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "user_state_user_id_doc_pk" PRIMARY KEY("user_id","doc")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "answer_events" ADD CONSTRAINT "answer_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_state" ADD CONSTRAINT "user_state_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "answer_events_seq_idx" ON "answer_events" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "answer_events_user_ts_idx" ON "answer_events" USING btree ("user_id","ts");--> statement-breakpoint
CREATE INDEX "answer_events_user_fact_idx" ON "answer_events" USING btree ("user_id","op","a","b");--> statement-breakpoint
CREATE INDEX "answer_events_user_seq_idx" ON "answer_events" USING btree ("user_id","seq");--> statement-breakpoint
CREATE INDEX "auth_sessions_user_idx" ON "auth_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_user_updated_idx" ON "sessions" USING btree ("user_id","server_updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_lower_idx" ON "users" USING btree (lower("email"));