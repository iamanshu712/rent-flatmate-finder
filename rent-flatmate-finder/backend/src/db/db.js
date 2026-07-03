import initSqlJs from 'sql.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.DB_PATH || './data/app.db';
const resolvedPath = path.isAbsolute(dbPath) ? dbPath : path.join(process.cwd(), dbPath);

fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });

let SQL;
let dbInstance;

// Initialize SQL.js
SQL = await initSqlJs();

// Load or create database
let filebuffer;
try {
  filebuffer = fs.readFileSync(resolvedPath);
} catch (e) {
  filebuffer = null;
}

dbInstance = new SQL.Database(filebuffer);

// Wrapper class to match better-sqlite3 API
class DatabaseWrapper {
  constructor(db, savePath) {
    this.db = db;
    this.savePath = savePath;
  }

  prepare(sql) {
    const self = this;
    return {
      run: (...params) => {
        try {
          const stmt = self.db.prepare(sql);
          stmt.bind(params);
          stmt.step();
          stmt.free();
          
          // Get last insert rowid
          let lastInsertRowid = null;
          try {
            const idStmt = self.db.prepare('SELECT last_insert_rowid() as id');
            if (idStmt.step()) {
              const row = idStmt.getAsObject();
              lastInsertRowid = row.id;
            }
            idStmt.free();
          } catch (e) {
            // Ignore if query fails
          }
          
          self._save();
          return { changes: self.db.getRowsModified(), lastInsertRowid };
        } catch (e) {
          throw new Error(`SQL Error: ${e.message}`);
        }
      },
      get: (...params) => {
        try {
          const stmt = self.db.prepare(sql);
          stmt.bind(params);
          let result = undefined;
          if (stmt.step()) {
            result = stmt.getAsObject();
          }
          stmt.free();
          return result;
        } catch (e) {
          console.error('SQL Error in get:', e, 'SQL:', sql, 'Params:', params);
          throw new Error(`SQL Error: ${e.message}`);
        }
      },
      all: (...params) => {
        try {
          const stmt = self.db.prepare(sql);
          stmt.bind(params);
          const results = [];
          while (stmt.step()) {
            results.push(stmt.getAsObject());
          }
          stmt.free();
          return results;
        } catch (e) {
          throw new Error(`SQL Error: ${e.message}`);
        }
      }
    };
  }

  exec(sql) {
    try {
      this.db.run(sql);
      this._save();
    } catch (e) {
      throw new Error(`SQL Error: ${e.message}`);
    }
  }

  pragma(pragma) {
    // Pragmas are not fully supported in sql.js, but we can ignore them for now
    return true;
  }

  _save() {
    try {
      const data = this.db.export();
      const buffer = Buffer.from(data);
      fs.writeFileSync(this.savePath, buffer);
    } catch (e) {
      console.error('Failed to save database:', e);
    }
  }
}

export const db = new DatabaseWrapper(dbInstance, resolvedPath);

const schema = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'tenant', 'admin')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tenant_profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  preferred_location TEXT NOT NULL,
  budget_min INTEGER NOT NULL,
  budget_max INTEGER NOT NULL,
  move_in_date TEXT,
  notes TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  location TEXT NOT NULL,
  rent INTEGER NOT NULL,
  available_from TEXT NOT NULL,
  room_type TEXT NOT NULL,
  furnishing_status TEXT NOT NULL,
  description TEXT,
  photos TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'filled')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS compatibility_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  score INTEGER NOT NULL,
  explanation TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('llm', 'rule_based')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id, listing_id)
);

CREATE TABLE IF NOT EXISTS interests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  responded_at TEXT,
  UNIQUE(tenant_id, listing_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  interest_id INTEGER NOT NULL REFERENCES interests(id) ON DELETE CASCADE,
  sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_listings_owner ON listings(owner_id);
CREATE INDEX IF NOT EXISTS idx_listings_status ON listings(status);
CREATE INDEX IF NOT EXISTS idx_interests_listing ON interests(listing_id);
CREATE INDEX IF NOT EXISTS idx_interests_tenant ON interests(tenant_id);
CREATE INDEX IF NOT EXISTS idx_messages_interest ON messages(interest_id);
`;

db.exec(schema);

export default db;
