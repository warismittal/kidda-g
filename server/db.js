const path = require('path');
const Database = require('better-sqlite3');

const { DB_PATH } = require('./paths');
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  age INTEGER,
  gender TEXT DEFAULT 'other',          -- male | female | other
  interested_in TEXT DEFAULT 'everyone', -- male | female | everyone
  bio TEXT DEFAULT '',
  interests TEXT DEFAULT '[]',
  city TEXT DEFAULT '',
  photo TEXT,
  last_seen INTEGER,
  created_at INTEGER DEFAULT (strftime('%s','now') * 1000)
);

CREATE TABLE IF NOT EXISTS swipes (
  swiper_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dir TEXT NOT NULL,                    -- like | pass | super
  created_at INTEGER DEFAULT (strftime('%s','now') * 1000),
  PRIMARY KEY (swiper_id, target_id)
);

CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,                   -- direct | group
  name TEXT,
  description TEXT DEFAULT '',
  avatar TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at INTEGER DEFAULT (strftime('%s','now') * 1000)
);

CREATE TABLE IF NOT EXISTS members (
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT DEFAULT 'member',           -- admin | member
  last_delivered_id INTEGER DEFAULT 0,
  last_read_id INTEGER DEFAULT 0,
  joined_at INTEGER DEFAULT (strftime('%s','now') * 1000),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id INTEGER REFERENCES users(id),
  type TEXT NOT NULL DEFAULT 'text',    -- text | image | audio | file | system
  body TEXT DEFAULT '',
  media_url TEXT,
  media_name TEXT,
  duration REAL,
  reply_to INTEGER,
  deleted INTEGER DEFAULT 0,
  created_at INTEGER DEFAULT (strftime('%s','now') * 1000)
);
CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, id);

CREATE TABLE IF NOT EXISTS reactions (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  PRIMARY KEY (message_id, user_id)
);

CREATE TABLE IF NOT EXISTS contacts (
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  nickname TEXT,
  created_at INTEGER DEFAULT (strftime('%s','now') * 1000),
  PRIMARY KEY (owner_id, contact_id)
);

CREATE TABLE IF NOT EXISTS statuses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,                   -- text | image | video
  body TEXT DEFAULT '',
  media_url TEXT,
  bg TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS status_views (
  status_id INTEGER NOT NULL REFERENCES statuses(id) ON DELETE CASCADE,
  viewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  viewed_at INTEGER NOT NULL,
  PRIMARY KEY (status_id, viewer_id)
);

CREATE TABLE IF NOT EXISTS reels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_url TEXT NOT NULL,
  media_type TEXT NOT NULL,             -- video | image
  caption TEXT DEFAULT '',
  views INTEGER DEFAULT 0,
  created_at INTEGER DEFAULT (strftime('%s','now') * 1000)
);
CREATE TABLE IF NOT EXISTS reel_likes (
  reel_id INTEGER NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (reel_id, user_id)
);
CREATE TABLE IF NOT EXISTS reel_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reel_id INTEGER NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at INTEGER DEFAULT (strftime('%s','now') * 1000)
);

CREATE TABLE IF NOT EXISTS communities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  avatar TEXT,
  created_by INTEGER REFERENCES users(id),
  announce_conv_id INTEGER,
  created_at INTEGER DEFAULT (strftime('%s','now') * 1000)
);
CREATE TABLE IF NOT EXISTS community_members (
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT DEFAULT 'member',
  joined_at INTEGER DEFAULT (strftime('%s','now') * 1000),
  PRIMARY KEY (community_id, user_id)
);
`);

db.exec(`
CREATE TABLE IF NOT EXISTS translations (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  lang TEXT NOT NULL,
  text TEXT NOT NULL,
  PRIMARY KEY (message_id, lang)
);
CREATE TABLE IF NOT EXISTS view_once_opens (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  opened_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id)
);`);

// Lightweight migrations for databases created by earlier versions.
function addColumn(table, col, def) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
addColumn('users', 'username', 'TEXT');
addColumn('users', 'phone', 'TEXT');
addColumn('users', 'about', "TEXT DEFAULT 'Hey there! I am using Kidda-G.'");
addColumn('users', 'is_bot', 'INTEGER DEFAULT 0');
addColumn('users', 'lang', "TEXT DEFAULT 'en'");
addColumn('messages', 'view_once', 'INTEGER DEFAULT 0');
addColumn('messages', 'lat', 'REAL');
addColumn('messages', 'lng', 'REAL');
addColumn('messages', 'live_until', 'INTEGER');
addColumn('messages', 'transcript', 'TEXT');
addColumn('users', 'voice_intro', 'TEXT');
db.exec(`CREATE TABLE IF NOT EXISTS user_stickers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  created_at INTEGER NOT NULL
)`);
addColumn('conversations', 'community_id', 'INTEGER');
addColumn('conversations', 'announce', 'INTEGER DEFAULT 0');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username)');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone ON users(phone)');

module.exports = db;
