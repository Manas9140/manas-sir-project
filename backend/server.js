import express from 'express';
import http from 'http';
import https from 'https';
import { Server } from 'socket.io';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import connectDB from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import serviceRequestRoutes from './routes/serviceRequestRoutes.js';
import offerRoutes from './routes/offerRoutes.js';

dotenv.config();

// Ensure uploads folder exists
if (!fs.existsSync('./uploads')) {
  fs.mkdirSync('./uploads');
}

const app = express();
const server = http.createServer(app);

// Socket.IO Server Setup
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
  },
});

// Attach socketio instance to express app
app.set('socketio', io);

// Socket.IO Event Handlers
io.on('connection', (socket) => {
  console.log(`[Socket.IO] New client connected: ${socket.id}`);

  // Vendor joins their target pincode room
  socket.on('joinPincodeRoom', (pincode) => {
    if (pincode) {
      const roomName = String(pincode).startsWith('pincode_') ? pincode : `pincode_${pincode}`;
      socket.join(roomName);
      console.log(`[Socket.IO] Socket ${socket.id} joined room: ${roomName}`);
    }
  });

  // Generic room join handler (supports room names like pincode_XXXXXX or city_XXXX)
  socket.on('joinRoom', (room) => {
    if (room) {
      socket.join(room);
      console.log(`[Socket.IO] Socket ${socket.id} joined room: ${room}`);
    }
  });

  // Service Request room join handler (request_${serviceRequestId})
  socket.on('joinRequestRoom', (serviceRequestId) => {
    if (serviceRequestId) {
      const roomName = String(serviceRequestId).startsWith('request_')
        ? serviceRequestId
        : `request_${serviceRequestId}`;
      socket.join(roomName);
      console.log(`[Socket.IO] Socket ${socket.id} joined room: ${roomName}`);
    }
  });

  socket.on('leaveRequestRoom', (serviceRequestId) => {
    if (serviceRequestId) {
      const roomName = String(serviceRequestId).startsWith('request_')
        ? serviceRequestId
        : `request_${serviceRequestId}`;
      socket.leave(roomName);
      console.log(`[Socket.IO] Socket ${socket.id} left room: ${roomName}`);
    }
  });

  // Leave room
  socket.on('leavePincodeRoom', (pincode) => {
    if (pincode) {
      const roomName = String(pincode).startsWith('pincode_') ? pincode : `pincode_${pincode}`;
      socket.leave(roomName);
      console.log(`[Socket.IO] Socket ${socket.id} left room: ${roomName}`);
    }
  });

  socket.on('leaveRoom', (room) => {
    if (room) {
      socket.leave(room);
      console.log(`[Socket.IO] Socket ${socket.id} left room: ${room}`);
    }
  });

  socket.on('disconnect', () => {
    console.log(`[Socket.IO] Client disconnected: ${socket.id}`);
  });
});

// Middlewares
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')));

import vendorAuthRoutes from './routes/vendorAuthRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import { setupChatSocket } from './socket/chatSocket.js';

// Setup Chat Socket.IO handlers
setupChatSocket(io);

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/vendor/auth', vendorAuthRoutes);
app.use('/api/service-requests', serviceRequestRoutes);
app.use('/api/offers', offerRoutes);
app.use('/api/chat', chatRoutes);

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'ok', message: 'Backend is active and running with Socket.IO' });
});

// Keep-alive self-ping to prevent Render free-tier 15-minute idle spin-down
const startKeepAlive = () => {
  const rawUrl =
    process.env.KEEP_ALIVE_URL ||
    process.env.RENDER_EXTERNAL_URL ||
    (process.env.RENDER ? 'https://manas-sir-project-7mng.onrender.com' : '');
  const baseUrl = rawUrl.replace(/\/+$/, '');

  if (!baseUrl) {
    console.log('[Keep-Alive] Skipped in local environment (set KEEP_ALIVE_URL to enable)');
    return;
  }

  const healthUrl = `${baseUrl}/api/health`;
  const intervalMs = Number(process.env.KEEP_ALIVE_INTERVAL_MS) || 14 * 60 * 1000; // 14 minutes
  const client = healthUrl.startsWith('https://') ? https : http;

  const ping = () => {
    const req = client.get(healthUrl, { timeout: 10000 }, (res) => {
      res.resume(); // Drain response body to free socket
      console.log(`[Keep-Alive] Ping ${healthUrl} -> ${res.statusCode}`);
    });
    req.on('timeout', () => {
      req.destroy(new Error('Request timed out'));
    });
    req.on('error', (err) => {
      console.warn(`[Keep-Alive] Ping failed: ${err.message}`);
    });
  };

  console.log(`[Keep-Alive] Enabled: pinging ${healthUrl} every ${Math.round(intervalMs / 60000)}m`);
  const timer = setInterval(ping, intervalMs);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }
};

// Connect DB and Start HTTP & WebSocket Server
const PORT = process.env.PORT || 5001;

connectDB().then(() => {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] Express & Socket.IO server running on http://0.0.0.0:${PORT}`);
    startKeepAlive();
  });
}).catch((err) => {
  console.error('[Server Error] Failed to connect DB', err);
});
