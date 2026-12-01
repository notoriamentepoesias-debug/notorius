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
  }
]
