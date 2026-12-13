CREATE TABLE "frame_revisions" (
	"drawingId" text NOT NULL,
	"frameId" uuid NOT NULL,
	"revision" integer NOT NULL,
	"content" jsonb NOT NULL,
	"createdBy" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "frame_revisions_drawingId_frameId_revision_pk" PRIMARY KEY("drawingId","frameId","revision"),
	CONSTRAINT "frame_revision_positive" CHECK ("frame_revisions"."revision" > 0)
);
--> statement-breakpoint
ALTER TABLE "frame_revisions" ADD CONSTRAINT "frame_revisions_drawingId_drawings_id_fk" FOREIGN KEY ("drawingId") REFERENCES "public"."drawings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "frame_revisions" ADD CONSTRAINT "frame_revisions_createdBy_users_id_fk" FOREIGN KEY ("createdBy") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;