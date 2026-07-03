import express from 'express';
import { db } from '../db/db.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

function getAuthorizedInterest(interestId, userId) {
  const interest = db
    .prepare(
      `SELECT i.*, l.owner_id, l.title AS listing_title
       FROM interests i JOIN listings l ON l.id = i.listing_id
       WHERE i.id = ?`
    )
    .get(interestId);

  if (!interest) return null;
  if (interest.status !== 'accepted') return { forbidden: true };
  if (interest.tenant_id !== userId && interest.owner_id !== userId) return { forbidden: true };
  return interest;
}

// List all accepted conversations for the current user (tenant or owner)
router.get('/conversations', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT i.id AS interest_id, i.listing_id, l.title AS listing_title,
              CASE WHEN l.owner_id = ? THEN t.name ELSE o.name END AS counterpart_name,
              i.responded_at
       FROM interests i
       JOIN listings l ON l.id = i.listing_id
       JOIN users o ON o.id = l.owner_id
       JOIN users t ON t.id = i.tenant_id
       WHERE i.status = 'accepted' AND (l.owner_id = ? OR i.tenant_id = ?)
       ORDER BY i.responded_at DESC`
    )
    .all(req.user.id, req.user.id, req.user.id);
  res.json({ conversations: rows });
});

// Fetch message history for a given accepted interest (conversation)
router.get('/:interestId/messages', requireAuth, (req, res) => {
  const interest = getAuthorizedInterest(req.params.interestId, req.user.id);
  if (!interest) return res.status(404).json({ error: 'Conversation not found' });
  if (interest.forbidden) return res.status(403).json({ error: 'You cannot access this conversation' });

  const messages = db
    .prepare('SELECT * FROM messages WHERE interest_id = ? ORDER BY created_at ASC')
    .all(req.params.interestId);
  res.json({ messages });
});

export default router;
