import express from 'express';
import { db } from '../db/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { notifyOwnerOfHighInterest, notifyTenantOfInterestResponse } from '../services/emailService.js';

const router = express.Router();
const HIGH_THRESHOLD = Number(process.env.HIGH_COMPATIBILITY_THRESHOLD || 80);

// Tenant sends an interest request on a listing
router.post('/', requireAuth, requireRole('tenant'), async (req, res) => {
  const { listing_id } = req.body || {};
  if (!listing_id) return res.status(400).json({ error: 'listing_id is required' });

  const listing = db.prepare('SELECT * FROM listings WHERE id = ?').get(listing_id);
  if (!listing || listing.status !== 'active') {
    return res.status(404).json({ error: 'Listing not available' });
  }

  const existing = db
    .prepare('SELECT id FROM interests WHERE tenant_id = ? AND listing_id = ?')
    .get(req.user.id, listing_id);
  if (existing) {
    return res.status(409).json({ error: 'You already expressed interest in this listing' });
  }

  const result = db
    .prepare('INSERT INTO interests (tenant_id, listing_id) VALUES (?, ?)')
    .run(req.user.id, listing_id);

  const owner = db.prepare('SELECT * FROM users WHERE id = ?').get(listing.owner_id);
  const scoreRow = db
    .prepare('SELECT * FROM compatibility_scores WHERE tenant_id = ? AND listing_id = ?')
    .get(req.user.id, listing_id);

  if (scoreRow && scoreRow.score >= HIGH_THRESHOLD) {
    // Fire-and-forget: an email failure must not block the interest request.
    notifyOwnerOfHighInterest({
      ownerEmail: owner.email,
      ownerName: owner.name,
      tenantName: req.user.name,
      listingTitle: listing.title,
      score: scoreRow.score,
      explanation: scoreRow.explanation,
    }).catch((err) => console.error('Email notification failed:', err.message));
  }

  const interest = db.prepare('SELECT * FROM interests WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ interest });
});

// Owner: view interests on their listings
router.get('/received', requireAuth, requireRole('owner'), (req, res) => {
  const rows = db
    .prepare(
      `SELECT i.*, u.name AS tenant_name, u.email AS tenant_email, l.title AS listing_title,
              cs.score AS compatibility_score, cs.explanation AS compatibility_explanation
       FROM interests i
       JOIN listings l ON l.id = i.listing_id
       JOIN users u ON u.id = i.tenant_id
       LEFT JOIN compatibility_scores cs ON cs.tenant_id = i.tenant_id AND cs.listing_id = i.listing_id
       WHERE l.owner_id = ?
       ORDER BY i.created_at DESC`
    )
    .all(req.user.id);
  res.json({ interests: rows });
});

// Tenant: view interests I've sent
router.get('/sent', requireAuth, requireRole('tenant'), (req, res) => {
  const rows = db
    .prepare(
      `SELECT i.*, l.title AS listing_title, l.location, l.rent
       FROM interests i
       JOIN listings l ON l.id = i.listing_id
       WHERE i.tenant_id = ?
       ORDER BY i.created_at DESC`
    )
    .all(req.user.id);
  res.json({ interests: rows });
});

// Owner accepts or declines an interest
router.patch('/:id', requireAuth, requireRole('owner'), async (req, res) => {
  const { status } = req.body || {};
  if (!['accepted', 'declined'].includes(status)) {
    return res.status(400).json({ error: "status must be 'accepted' or 'declined'" });
  }

  const interest = db
    .prepare(
      `SELECT i.*, l.owner_id, l.title AS listing_title
       FROM interests i JOIN listings l ON l.id = i.listing_id
       WHERE i.id = ?`
    )
    .get(req.params.id);

  if (!interest) return res.status(404).json({ error: 'Interest not found' });
  if (interest.owner_id !== req.user.id) return res.status(403).json({ error: 'Not your listing' });

  db.prepare("UPDATE interests SET status = ?, responded_at = datetime('now') WHERE id = ?").run(
    status,
    interest.id
  );

  const tenant = db.prepare('SELECT * FROM users WHERE id = ?').get(interest.tenant_id);
  notifyTenantOfInterestResponse({
    tenantEmail: tenant.email,
    tenantName: tenant.name,
    listingTitle: interest.listing_title,
    status,
  }).catch((err) => console.error('Email notification failed:', err.message));

  const updated = db.prepare('SELECT * FROM interests WHERE id = ?').get(interest.id);
  res.json({ interest: updated });
});

export default router;
