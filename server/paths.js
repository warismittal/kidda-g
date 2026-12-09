// Where Kidda-G keeps its data. Set DATA_DIR to a persistent disk in production (e.g. /var/data on Render).
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : ROOT;
const paths = {
  DATA_DIR,
  DB_PATH: process.env.DB_PATH || path.join(DATA_DIR, 'kiddag.db'),
  UPLOAD_DIR: path.join(DATA_DIR, 'uploads'),
  PRIVATE_DIR: path.join(DATA_DIR, 'private-uploads'), // view-once media — never served statically
};
for (const d of [DATA_DIR, paths.UPLOAD_DIR, paths.PRIVATE_DIR]) fs.mkdirSync(d, { recursive: true });
module.exports = paths;
