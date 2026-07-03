import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { db } from './db.js';

// Creates a default admin account if none exists yet.
const ADMIN_EMAIL = 'admin@rentflat.example.com';
const ADMIN_PASSWORD = 'Admin@12345';

const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(ADMIN_EMAIL);

if (existing) {
  console.log('Admin user already exists:', ADMIN_EMAIL);
} else {
  const hash = bcrypt.hashSync(ADMIN_PASSWORD, 10);
  db.prepare(
    'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)'
  ).run('Platform Admin', ADMIN_EMAIL, hash, 'admin');
  console.log('Created admin user:');
  console.log('  email   :', ADMIN_EMAIL);
  console.log('  password:', ADMIN_PASSWORD);
  console.log('Change this password after first login.');
}
