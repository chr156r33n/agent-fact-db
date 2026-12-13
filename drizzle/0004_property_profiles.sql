CREATE TABLE property_profiles (
  list_id TEXT PRIMARY KEY REFERENCES lists(id) ON DELETE CASCADE,
  slug TEXT NOT NULL DEFAULT '',
  wikidata_qid TEXT,
  alternate_qid TEXT,
  status TEXT NOT NULL CHECK (status IN ('confirmed', 'review', 'gap')),
  note TEXT NOT NULL DEFAULT '',
  evidence TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX property_profiles_confirmed_qid ON property_profiles(wikidata_qid)
  WHERE status = 'confirmed';
CREATE UNIQUE INDEX property_profiles_slug ON property_profiles(slug) WHERE slug <> '';
