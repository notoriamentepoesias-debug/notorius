// Migrações versionadas. Nunca editar uma migração já publicada; adicionar nova versão.
export const MIGRATIONS: { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `
CREATE TABLE projects (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, language TEXT NOT NULL, niche TEXT NOT NULL DEFAULT '',
  style TEXT NOT NULL DEFAULT '', settings TEXT NOT NULL DEFAULT '{}', archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_projects_name ON projects(name COLLATE NOCASE);

CREATE TABLE profiles (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  platform TEXT NOT NULL, kind TEXT NOT NULL, id_type TEXT NOT NULL, external_id TEXT NOT NULL, url TEXT NOT NULL,
  ownership TEXT NOT NULL CHECK (ownership IN ('own','competitor','reference')),
  display_name TEXT NOT NULL DEFAULT '', language TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  needs_resolution INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL, auth_ref TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_profiles_target ON profiles(project_id, platform, kind, external_id);
CREATE INDEX ix_profiles_project ON profiles(project_id);

CREATE TABLE episodes (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL, status TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, summary TEXT NOT NULL DEFAULT '',
  due_date TEXT, hours REAL, cost REAL, checklist TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX ix_episodes_project_status ON episodes(project_id, status);

CREATE TABLE episode_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  at TEXT NOT NULL, field TEXT NOT NULL, old_value TEXT, new_value TEXT
);
CREATE INDEX ix_episode_history ON episode_history(episode_id, at);

CREATE TABLE assets (
  id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  path TEXT NOT NULL, role TEXT NOT NULL, sha256 TEXT, size INTEGER, mime TEXT NOT NULL DEFAULT '',
  origin TEXT NOT NULL, rights TEXT NOT NULL DEFAULT '', missing INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_assets_episode_path ON assets(episode_id, path);

CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL,
  entity_type TEXT NOT NULL, entity_id TEXT, details TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX ix_audit_at ON audit_log(at);

CREATE VIRTUAL TABLE search_index USING fts5(
  entity_type UNINDEXED, entity_id UNINDEXED, project_id UNINDEXED, title, body,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TRIGGER trg_projects_ai AFTER INSERT ON projects BEGIN
  INSERT INTO search_index VALUES ('project', NEW.id, NEW.id, NEW.name, NEW.niche || ' ' || NEW.style || ' ' || NEW.settings);
END;
CREATE TRIGGER trg_projects_au AFTER UPDATE ON projects BEGIN
  DELETE FROM search_index WHERE entity_type='project' AND entity_id=OLD.id;
  INSERT INTO search_index VALUES ('project', NEW.id, NEW.id, NEW.name, NEW.niche || ' ' || NEW.style || ' ' || NEW.settings);
END;
CREATE TRIGGER trg_projects_ad AFTER DELETE ON projects BEGIN
  DELETE FROM search_index WHERE entity_type='project' AND entity_id=OLD.id;
END;
CREATE TRIGGER trg_profiles_ai AFTER INSERT ON profiles BEGIN
  INSERT INTO search_index VALUES ('profile', NEW.id, NEW.project_id, NEW.display_name || ' ' || NEW.external_id, NEW.platform || ' ' || NEW.url || ' ' || NEW.notes);
END;
CREATE TRIGGER trg_profiles_au AFTER UPDATE ON profiles BEGIN
  DELETE FROM search_index WHERE entity_type='profile' AND entity_id=OLD.id;
  INSERT INTO search_index VALUES ('profile', NEW.id, NEW.project_id, NEW.display_name || ' ' || NEW.external_id, NEW.platform || ' ' || NEW.url || ' ' || NEW.notes);
END;
CREATE TRIGGER trg_profiles_ad AFTER DELETE ON profiles BEGIN
  DELETE FROM search_index WHERE entity_type='profile' AND entity_id=OLD.id;
END;
CREATE TRIGGER trg_episodes_ai AFTER INSERT ON episodes BEGIN
  INSERT INTO search_index VALUES ('episode', NEW.id, NEW.project_id, NEW.title, NEW.summary || ' ' || NEW.status);
END;
CREATE TRIGGER trg_episodes_au AFTER UPDATE ON episodes BEGIN
  DELETE FROM search_index WHERE entity_type='episode' AND entity_id=OLD.id;
  INSERT INTO search_index VALUES ('episode', NEW.id, NEW.project_id, NEW.title, NEW.summary || ' ' || NEW.status);
END;
CREATE TRIGGER trg_episodes_ad AFTER DELETE ON episodes BEGIN
  DELETE FROM search_index WHERE entity_type='episode' AND entity_id=OLD.id;
END;
CREATE TRIGGER trg_assets_ai AFTER INSERT ON assets BEGIN
  INSERT INTO search_index VALUES ('asset', NEW.id, (SELECT project_id FROM episodes WHERE id=NEW.episode_id), NEW.path, NEW.role || ' ' || NEW.rights);
END;
CREATE TRIGGER trg_assets_ad AFTER DELETE ON assets BEGIN
  DELETE FROM search_index WHERE entity_type='asset' AND entity_id=OLD.id;
END;
`
  },
  {
    version: 2,
    sql: `
CREATE TABLE ideas (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', impact INTEGER NOT NULL DEFAULT 3, effort INTEGER NOT NULL DEFAULT 3,
  confidence INTEGER NOT NULL DEFAULT 3, hypothesis TEXT NOT NULL DEFAULT '', result TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'nova', episode_id TEXT REFERENCES episodes(id) ON DELETE SET NULL,
  norm_title TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX ix_ideas_project ON ideas(project_id, status);

CREATE TABLE characters (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL, role TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', visual TEXT NOT NULL DEFAULT '',
  voice TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_characters ON characters(project_id, name COLLATE NOCASE);

CREATE TABLE continuity_notes (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  episode_id TEXT REFERENCES episodes(id) ON DELETE SET NULL, kind TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX ix_continuity ON continuity_notes(project_id, created_at);

CREATE TABLE scripts (
  id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, version INTEGER NOT NULL,
  language TEXT NOT NULL, hooks TEXT NOT NULL DEFAULT '[]', body TEXT NOT NULL DEFAULT '', target_seconds INTEGER,
  words_per_minute INTEGER NOT NULL DEFAULT 150, status TEXT NOT NULL DEFAULT 'rascunho', unverified TEXT NOT NULL DEFAULT '',
  scenes TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_scripts_version ON scripts(episode_id, version);

CREATE TABLE metadata_versions (
  id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE, platform TEXT NOT NULL,
  version INTEGER NOT NULL, variant TEXT NOT NULL DEFAULT 'A', title TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]', hashtags TEXT NOT NULL DEFAULT '[]', rationale TEXT NOT NULL DEFAULT '',
  selected INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE INDEX ix_metadata ON metadata_versions(episode_id, platform, version);

CREATE TABLE prompts (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'geral', target_tool TEXT NOT NULL DEFAULT 'geral',
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL, favorite INTEGER NOT NULL DEFAULT 0, tags TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE prompt_versions (
  id TEXT PRIMARY KEY, prompt_id TEXT NOT NULL REFERENCES prompts(id) ON DELETE CASCADE, version INTEGER NOT NULL,
  body TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', rating INTEGER, created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_prompt_versions ON prompt_versions(prompt_id, version);

CREATE TABLE skills (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', source_path TEXT NOT NULL,
  source_repo TEXT NOT NULL DEFAULT '', license TEXT NOT NULL DEFAULT 'não encontrada', category TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pendente', active INTEGER NOT NULL DEFAULT 0, current_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_skills_path ON skills(source_path);
CREATE TABLE skill_versions (
  id TEXT PRIMARY KEY, skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE, version INTEGER NOT NULL,
  sha256 TEXT NOT NULL, body TEXT NOT NULL, imported_at TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_skill_versions ON skill_versions(skill_id, version);

CREATE TABLE sound_resources (
  id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, library TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL,
  license TEXT NOT NULL DEFAULT 'a confirmar', created_at TEXT NOT NULL
);

CREATE TABLE jobs (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, status TEXT NOT NULL, progress REAL, label TEXT NOT NULL DEFAULT '',
  input TEXT NOT NULL DEFAULT '{}', output TEXT, error TEXT, created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT
);
CREATE INDEX ix_jobs_status ON jobs(status, created_at);

CREATE TABLE transcripts (
  id TEXT PRIMARY KEY, source_path TEXT NOT NULL, source_sha256 TEXT, episode_id TEXT REFERENCES episodes(id) ON DELETE SET NULL,
  language TEXT NOT NULL, model TEXT NOT NULL, segments TEXT NOT NULL, edited INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE clips (
  id TEXT PRIMARY KEY, source TEXT NOT NULL, session TEXT NOT NULL, path TEXT NOT NULL UNIQUE, sha256 TEXT, size INTEGER,
  title TEXT NOT NULL DEFAULT '', score INTEGER, srt_path TEXT, thumb_path TEXT, project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  episode_id TEXT REFERENCES episodes(id) ON DELETE SET NULL, origin_note TEXT NOT NULL DEFAULT '', imported_at TEXT NOT NULL
);

CREATE TABLE publications (
  id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL, platform TEXT NOT NULL, scheduled_utc TEXT NOT NULL, timezone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'planejada', mode TEXT NOT NULL DEFAULT 'manual', package_path TEXT, notes TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT NOT NULL UNIQUE, external_id TEXT, attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX ix_publications_when ON publications(scheduled_utc);

CREATE TRIGGER trg_ideas_ai AFTER INSERT ON ideas BEGIN
  INSERT INTO search_index VALUES ('idea', NEW.id, NEW.project_id, NEW.title, NEW.description || ' ' || NEW.hypothesis);
END;
CREATE TRIGGER trg_ideas_au AFTER UPDATE ON ideas BEGIN
  DELETE FROM search_index WHERE entity_type='idea' AND entity_id=OLD.id;
  INSERT INTO search_index VALUES ('idea', NEW.id, NEW.project_id, NEW.title, NEW.description || ' ' || NEW.hypothesis);
END;
CREATE TRIGGER trg_ideas_ad AFTER DELETE ON ideas BEGIN DELETE FROM search_index WHERE entity_type='idea' AND entity_id=OLD.id; END;
CREATE TRIGGER trg_characters_ai AFTER INSERT ON characters BEGIN
  INSERT INTO search_index VALUES ('character', NEW.id, NEW.project_id, NEW.name, NEW.description || ' ' || NEW.visual);
END;
CREATE TRIGGER trg_characters_au AFTER UPDATE ON characters BEGIN
  DELETE FROM search_index WHERE entity_type='character' AND entity_id=OLD.id;
  INSERT INTO search_index VALUES ('character', NEW.id, NEW.project_id, NEW.name, NEW.description || ' ' || NEW.visual);
END;
CREATE TRIGGER trg_characters_ad AFTER DELETE ON characters BEGIN DELETE FROM search_index WHERE entity_type='character' AND entity_id=OLD.id; END;
CREATE TRIGGER trg_prompts_ai AFTER INSERT ON prompts BEGIN
  INSERT INTO search_index VALUES ('prompt', NEW.id, NEW.project_id, NEW.title, NEW.category || ' ' || NEW.target_tool || ' ' || NEW.tags);
END;
CREATE TRIGGER trg_prompts_au AFTER UPDATE ON prompts BEGIN
  DELETE FROM search_index WHERE entity_type='prompt' AND entity_id=OLD.id;
  INSERT INTO search_index VALUES ('prompt', NEW.id, NEW.project_id, NEW.title, NEW.category || ' ' || NEW.target_tool || ' ' || NEW.tags);
END;
CREATE TRIGGER trg_prompts_ad AFTER DELETE ON prompts BEGIN DELETE FROM search_index WHERE entity_type='prompt' AND entity_id=OLD.id; END;
CREATE TRIGGER trg_skills_ai AFTER INSERT ON skills BEGIN
  INSERT INTO search_index VALUES ('skill', NEW.id, NULL, NEW.name, NEW.description || ' ' || NEW.source_repo);
END;
CREATE TRIGGER trg_skills_ad AFTER DELETE ON skills BEGIN DELETE FROM search_index WHERE entity_type='skill' AND entity_id=OLD.id; END;
`
  }
]
