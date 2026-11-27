const path = require('path');
const express = require('express');
const config = require('./config');
const authRoutes = require('./routes/authRoutes');
const staffRoutes = require('./routes/staffRoutes');
const certificateRoutes = require('./routes/certificateRoutes');
const verifyRoutes = require('./routes/verifyRoutes');
const blockchainRoutes = require('./routes/blockchainRoutes');

function createApp() {
  const app = express();

  app.set('trust proxy', true);

  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET, POST, PUT, PATCH, DELETE, OPTIONS'
    );
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, Accept'
    );
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    return next();
  });

  app.use(express.json({ limit: '8mb' }));
  app.use(express.urlencoded({ extended: true }));

  const publicDir = path.join(__dirname, 'public');
  app.use(express.static(publicDir));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: config.APP_NAME,
      version: config.VERSION,
      institution: config.INSTITUTION.name,
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/staff', staffRoutes);
  app.use('/api/certificates', certificateRoutes);
  app.use('/api/verify', verifyRoutes);
  app.use('/api/blockchain', blockchainRoutes);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    const status = err.statusCode || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'Uploaded file exceeds the maximum allowed size.'
        : err.message || 'An unexpected server error occurred.';
    if (status >= 500) {
      console.error('[NSUK Portal Error]:', err);
    }
    res.status(status).json({ error: message });
  });

  return app;
}

module.exports = createApp;
