import express from 'express';
import { db } from '../db/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = express.Router();

// Create or update the current tenant's profile
router.put('/me/profile', requireAuth, requireRole('tenant'), (req, res) => {
  const { preferred_location, budget_min, budget_max, move_in_date, notes } = req.body || {};

  if (!preferred_location || budget_min == null || budget_max == null) {
    return res.status(400).json({ error: 'preferred_location, budget_min, and budget_max are required' });
  }
  if (Number(budget_min) > Number(budget_max)) {
    return res.status(400).json({ error: 'budget_min cannot be greater than budget_max' });
  }

  const existing = db.prepare('SELECT id FROM tenant_profiles WHERE user_id = ?').get(req.user.id);

  if (existing) {
    db.prepare(
      `UPDATE tenant_profiles
       SET preferred_location = ?, budget_min = ?, budget_max = ?, move_in_date = ?, notes = ?, updated_at = datetime('now')
       WHERE user_id = ?`
    ).run(preferred_location, budget_min, budget_max, move_in_date || null, notes || null, req.user.id);
  } else {
    db.prepare(
      `INSERT INTO tenant_profiles (user_id, preferred_location, budget_min, budget_max, move_in_date, notes)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(req.user.id, preferred_location, budget_min, budget_max, move_in_date || null, notes || null);
  }

  const profile = db.prepare('SELECT * FROM tenant_profiles WHERE user_id = ?').get(req.user.id);
  res.json({ profile });
});

router.get('/me/profile', requireAuth, requireRole('tenant'), (req, res) => {
  const profile = db.prepare('SELECT * FROM tenant_profiles WHERE user_id = ?').get(req.user.id);
  if (!profile) return res.status(404).json({ error: 'No profile yet - create one first' });
  res.json({ profile });
});

export default router;
