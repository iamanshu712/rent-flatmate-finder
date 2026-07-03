import express from 'express';
import { db } from '../db/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { computeCompatibility } from '../services/llmService.js';

const router = express.Router();

// Owner creates a listing
router.post('/', requireAuth, requireRole('owner'), (req, res) => {
  const { title, location, rent, available_from, room_type, furnishing_status, description, photos } =
    req.body || {};

  if (!title || !location || !rent || !available_from || !room_type || !furnishing_status) {
    return res.status(400).json({
      error: 'title, location, rent, available_from, room_type, and furnishing_status are required',
    });
  }

  const result = db
    .prepare(
      `INSERT INTO listings (owner_id, title, location, rent, available_from, room_type, furnishing_status, description, photos)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.user.id,
      title,
      location,
      rent,
      available_from,
      room_type,
      furnishing_status,
      description || '',
      JSON.stringify(photos || [])
    );

  const listing = db.prepare('SELECT * FROM listings WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ listing });
});

// Owner: list my own listings
router.get('/mine', requireAuth, requireRole('owner'), (req, res) => {
  const listings = db.prepare('SELECT * FROM listings WHERE owner_id = ? ORDER BY created_at DESC').all(req.user.id);
  res.json({ listings });
});

// Owner marks a listing as filled
router.patch('/:id/fill', requireAuth, requireRole('owner'), (req, res) => {
  const listing = db.prepare('SELECT * FROM listings WHERE id = ?').get(req.params.id);
  if (!listing) return res.status(404).json({ error: 'Listing not found' });
  if (listing.owner_id !== req.user.id) return res.status(403).json({ error: 'Not your listing' });

  db.prepare("UPDATE listings SET status = 'filled' WHERE id = ?").run(listing.id);
  res.json({ listing: db.prepare('SELECT * FROM listings WHERE id = ?').get(listing.id) });
});

// Tenant: browse + filter listings, ranked by AI compatibility score
router.get('/', requireAuth, requireRole('tenant'), async (req, res) => {
  const { location, max_budget } = req.query;

  const profile = db.prepare('SELECT * FROM tenant_profiles WHERE user_id = ?').get(req.user.id);
  if (!profile) {
    return res.status(400).json({ error: 'Create your tenant profile before browsing listings' });
  }

  let query = "SELECT * FROM listings WHERE status = 'active'";
  const params = [];
  if (location) {
    query += ' AND location LIKE ?';
    params.push(`%${location}%`);
  }
  if (max_budget) {
    query += ' AND rent <= ?';
    params.push(Number(max_budget));
  }

  const listings = db.prepare(query).all(...params);

  const ranked = await Promise.all(
    listings.map(async (listing) => {
      let scoreRow = db
        .prepare('SELECT * FROM compatibility_scores WHERE tenant_id = ? AND listing_id = ?')
        .get(req.user.id, listing.id);

      if (!scoreRow) {
        // Compute once, then cache. Per spec: score/explanation stored in DB,
        // never recomputed on every request.
        const result = await computeCompatibility(listing, profile);
        db.prepare(
          `INSERT INTO compatibility_scores (tenant_id, listing_id, score, explanation, source)
           VALUES (?, ?, ?, ?, ?)`
        ).run(req.user.id, listing.id, result.score, result.explanation, result.source);
        scoreRow = { score: result.score, explanation: result.explanation, source: result.source };
      }

      return {
        ...listing,
        photos: JSON.parse(listing.photos),
        compatibility: {
          score: scoreRow.score,
          explanation: scoreRow.explanation,
          source: scoreRow.source,
        },
      };
    })
  );

  ranked.sort((a, b) => b.compatibility.score - a.compatibility.score);
  res.json({ listings: ranked });
});

router.get('/:id', requireAuth, (req, res) => {
  const listing = db.prepare('SELECT * FROM listings WHERE id = ?').get(req.params.id);
  if (!listing) return res.status(404).json({ error: 'Listing not found' });
  res.json({ listing: { ...listing, photos: JSON.parse(listing.photos) } });
});

export default router;
