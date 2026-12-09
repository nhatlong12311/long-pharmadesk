CREATE TABLE daily_reports (
 day TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 1, filename TEXT NOT NULL,
 imported_at TEXT NOT NULL, lines TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE code_attempts (key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires INTEGER NOT NULL);
