CREATE TABLE drugs (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL, unit TEXT NOT NULL,
  scope TEXT NOT NULL CHECK(scope IN ('shelf','whole')), start TEXT NOT NULL,
  label_key TEXT NOT NULL UNIQUE
);
--> statement-breakpoint
CREATE UNIQUE INDEX drugs_code ON drugs(code COLLATE NOCASE) WHERE code <> '';
--> statement-breakpoint
CREATE TABLE counts (
  drug TEXT NOT NULL REFERENCES drugs(id), day TEXT NOT NULL, data TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(drug,day)
);
--> statement-breakpoint
CREATE INDEX counts_day ON counts(day);
