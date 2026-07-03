import express from 'express';
import { db } from '../db/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth, requireRole('admin'));

router.get('/users', (req, res) => {
  const users = db.prepare('SELECT id, name, email, role, created_at FROM users ORDER BY created_at DESC').all();
  res.json({ users });
});

router.delete('/users/:id', (req, res) => {
  db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

router.get('/listings', (req, res) => {
  const listings = db
    .prepare(
      `SELECT l.*, u.name AS owner_name, u.email AS owner_email
       FROM listings l JOIN users u ON u.id = l.owner_id
       ORDER BY l.created_at DESC`
    )
    .all();
  res.json({ listings });
});

router.delete('/listings/:id', (req, res) => {
  db.prepare('DELETE FROM listings WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

router.get('/activity', (req, res) => {
  const counts = {
    users: db.prepare('SELECT COUNT(*) AS c FROM users').get().c,
    owners: db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'owner'").get().c,
    tenants: db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'tenant'").get().c,
    listings: db.prepare('SELECT COUNT(*) AS c FROM listings').get().c,
    active_listings: db.prepare("SELECT COUNT(*) AS c FROM listings WHERE status = 'active'").get().c,
    filled_listings: db.prepare("SELECT COUNT(*) AS c FROM listings WHERE status = 'filled'").get().c,
    interests: db.prepare('SELECT COUNT(*) AS c FROM interests').get().c,
    accepted_interests: db.prepare("SELECT COUNT(*) AS c FROM interests WHERE status = 'accepted'").get().c,
    messages: db.prepare('SELECT COUNT(*) AS c FROM messages').get().c,
    avg_compatibility_score: db.prepare('SELECT AVG(score) AS a FROM compatibility_scores').get().a,
  };
  res.json({ activity: counts });
});

export default router;
