import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import http from 'http';

import authRoutes from './routes/auth.js';
import tenantRoutes from './routes/tenants.js';
import listingRoutes from './routes/listings.js';
import interestRoutes from './routes/interests.js';
import chatRoutes from './routes/chat.js';
import adminRoutes from './routes/admin.js';
import { attachChatServer } from './websocket/chatServer.js';
import './db/db.js'; // ensures schema is created on boot

const app = express();
app.use(cors({ origin: process.env.CLIENT_ORIGIN || '*' }));
app.use(express.json());

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.use('/api/auth', authRoutes);
app.use('/api/tenants', tenantRoutes);
app.use('/api/listings', listingRoutes);
app.use('/api/interests', interestRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/admin', adminRoutes);

// Centralized error handler
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

const server = http.createServer(app);
attachChatServer(server);

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => {
  console.log(`Rent & Flatmate Finder API listening on http://localhost:${PORT}`);
  console.log(`WebSocket chat available at ws://localhost:${PORT}/ws/chat`);
});
