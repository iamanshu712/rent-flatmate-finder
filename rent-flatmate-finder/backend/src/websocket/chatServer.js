import { WebSocketServer } from 'ws';
import jwt from 'jsonwebtoken';
import { db } from '../db/db.js';

/**
 * Real-time chat over WebSocket.
 *
 * Connect with: ws://HOST:PORT/ws/chat?token=<JWT>&interestId=<id>
 *
 * Only the tenant and owner involved in an ACCEPTED interest may join a
 * room. Messages are persisted to the `messages` table immediately, then
 * broadcast to all sockets currently in that room.
 */
export function attachChatServer(server) {
  const wss = new WebSocketServer({ noServer: true });

  // interestId -> Set of ws connections
  const rooms = new Map();

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname !== '/ws/chat') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, url);
    });
  });

  wss.on('connection', (ws, req, url) => {
    const token = url.searchParams.get('token');
    const interestId = url.searchParams.get('interestId');

    let user;
    try {
      user = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
      ws.close(4001, 'Invalid or missing token');
      return;
    }

    const interest = db
      .prepare(
        `SELECT i.*, l.owner_id FROM interests i
         JOIN listings l ON l.id = i.listing_id
         WHERE i.id = ?`
      )
      .get(interestId);

    if (!interest || interest.status !== 'accepted') {
      ws.close(4004, 'Conversation not found or not yet accepted');
      return;
    }
    if (interest.tenant_id !== user.id && interest.owner_id !== user.id) {
      ws.close(4003, 'You are not part of this conversation');
      return;
    }

    if (!rooms.has(interestId)) rooms.set(interestId, new Set());
    rooms.get(interestId).add(ws);
    ws.interestId = interestId;
    ws.userId = user.id;

    ws.send(JSON.stringify({ type: 'connected', interestId: Number(interestId) }));

    ws.on('message', (raw) => {
      let payload;
      try {
        payload = JSON.parse(raw.toString());
      } catch {
        return ws.send(JSON.stringify({ type: 'error', error: 'Malformed message' }));
      }

      if (payload.type !== 'message' || !payload.body || !payload.body.trim()) {
        return ws.send(JSON.stringify({ type: 'error', error: 'Message body is required' }));
      }

      const result = db
        .prepare('INSERT INTO messages (interest_id, sender_id, body) VALUES (?, ?, ?)')
        .run(interestId, user.id, payload.body.trim());

      const saved = db.prepare('SELECT * FROM messages WHERE id = ?').get(result.lastInsertRowid);

      const outgoing = JSON.stringify({ type: 'message', message: saved });
      for (const client of rooms.get(interestId) || []) {
        if (client.readyState === client.OPEN) client.send(outgoing);
      }
    });

    ws.on('close', () => {
      rooms.get(interestId)?.delete(ws);
      if (rooms.get(interestId)?.size === 0) rooms.delete(interestId);
    });
  });

  return wss;
}
