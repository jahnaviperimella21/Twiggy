import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { getActiveProvider } from './agent.js';
import { CONFIG, ROOT_DIR, SUPPORTED_CITIES } from './config.js';
import { getDb } from './db.js';
import { handleMcpRequest } from './mcp.js';
import { authRouter } from './routes/auth.js';
import { chatRouter } from './routes/chat.js';
import { commerceRouter } from './routes/commerce.js';

export function createApp() {
  // Ensure DB & seed exist before accepting requests
  getDb();

  const app = express();
  app.use(
    cors({
      origin: CONFIG.corsOrigin === '*' ? true : CONFIG.corsOrigin.split(',').map((s) => s.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  // Health & info endpoint
  app.get('/api/health', (_req, res) => {
    const db = getDb();
    const restCount = (db.prepare('SELECT COUNT(*) as c FROM restaurants').get() as { c: number }).c;
    const dishCount = (db.prepare('SELECT COUNT(*) as c FROM dishes').get() as { c: number }).c;
    const provider = getActiveProvider();
    res.json({
      status: 'ok',
      service: 'twiggy-genie',
      restaurants: restCount,
      dishes: dishCount,
      cities: SUPPORTED_CITIES,
      mcp_endpoint: '/mcp',
      eval_token_endpoint: '/api/eval/token',
      agent_provider: provider.kind,
      agent_model: provider.model,
    });
  });

  // Remote Streamable HTTP MCP Endpoint (per-user Bearer token)
  app.all('/mcp', (req, res) => {
    void handleMcpRequest(req, res);
  });

  // REST API routes
  app.use('/api', authRouter);
  app.use('/api', commerceRouter);
  app.use('/api', chatRouter);

  // Serve built React frontend in production
  const webDist = path.join(ROOT_DIR, 'web', 'dist');
  if (fs.existsSync(webDist)) {
    app.use(express.static(webDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path === '/mcp') {
        next();
        return;
      }
      res.sendFile(path.join(webDist, 'index.html'));
    });
  }

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]).endsWith('index.js');
const isTsxMain = process.argv[1] && path.resolve(process.argv[1]).endsWith('index.ts');

if (isMain || isTsxMain) {
  const app = createApp();
  app.listen(CONFIG.port, () => {
    const p = getActiveProvider();
    console.log(`\n🍛 Twiggy Genie server listening on http://localhost:${CONFIG.port}`);
    console.log(`   • MCP endpoint:     http://localhost:${CONFIG.port}/mcp (Streamable HTTP + Bearer)`);
    console.log(`   • Eval token API:   POST http://localhost:${CONFIG.port}/api/eval/token`);
    console.log(`   • Genie provider:   ${p.kind} (${p.model})\n`);
  });
}
