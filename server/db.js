import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Opens (and if needed creates) the SQLite database in `dataDir`.
 *
 * Tables:
 *   documents – one row per contract (any template: sale, loan, accident…)
 *   parties   – the people in a contract. A row is created when someone is
 *               invited; it gets a token_hash once they join.
 *   photos    – evidence photos (image files live in dataDir/files/<documentId>/)
 *   audit     – who looked at or changed what, and when
 */
export function openDatabase(dataDir) {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'agreed.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS documents (
      id               TEXT PRIMARY KEY,
      type             TEXT NOT NULL,      -- template id: sale, rental, loan, service, crash, blank
      template_version INTEGER NOT NULL,
      title            TEXT NOT NULL DEFAULT '',
      fields           TEXT NOT NULL DEFAULT '{}', -- the agreed facts (price, dates…)
      terms            TEXT NOT NULL DEFAULT '',   -- extra terms in the parties' own words
      created_at       TEXT NOT NULL,
      created_by       TEXT NOT NULL,      -- party id of the creator
      locked_at        TEXT,
      lock_hash        TEXT                -- fingerprint of everything when it was locked
    );

    CREATE TABLE IF NOT EXISTS parties (
      id               TEXT PRIMARY KEY,
      document_id      TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      position         INTEGER NOT NULL,
      role             TEXT NOT NULL,      -- e.g. seller, buyer, driver, witness
      invite_name      TEXT NOT NULL DEFAULT '', -- who the inviter meant, e.g. "Mikko"
      invite_hash      TEXT,               -- SHA-256 of the one-time invite secret
      token_hash       TEXT UNIQUE,        -- SHA-256 of their access key (NULL until joined)
      joined_at        TEXT,
      contact          TEXT NOT NULL DEFAULT '{}',
      fields           TEXT NOT NULL DEFAULT '{}', -- template partyFields, e.g. license plate
      done             INTEGER NOT NULL DEFAULT 0,
      signature_file   TEXT,
      signature_sha256 TEXT,
      signed_content   TEXT,               -- content fingerprint this person agreed to
      signed_at        TEXT
    );

    CREATE TABLE IF NOT EXISTS photos (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id      TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      taken_by         TEXT NOT NULL,
      file_name        TEXT NOT NULL,
      sha256           TEXT NOT NULL,
      captured_at      TEXT NOT NULL,      -- phone's clock when taken
      received_at      TEXT NOT NULL,      -- server's clock on arrival (the phone can't fake it)
      lat REAL, lng REAL, accuracy REAL
    );

    CREATE TABLE IF NOT EXISTS audit (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id      TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      party_id         TEXT,
      action           TEXT NOT NULL,
      at               TEXT NOT NULL
    );
  `);
  return db;
}
