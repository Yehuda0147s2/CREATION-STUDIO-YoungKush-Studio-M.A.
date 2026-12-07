import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from './server/core/db';
import { EXPORTS_DIR, WORKSPACE_DIR, ensureStudioDirectories } from './server/core/paths';
import { createApiRouter } from './server/routes/api';
import { jobManager } from './server/services/jobManager';
import { seedDatabaseSkeletonSync, seedInitialStudioData } from './server/services/seedStudio';

dotenv.config();

async function startServer() {
  ensureStudioDirectories();
  getDb();
  jobManager.recoverInterruptedJobs();
  seedDatabaseSkeletonSync();

  const app = express();
  const port = Number(process.env.CREATION_STUDIO_PORT) || 3000;

  app.use(express.json({ limit: '15mb' }));
  app.use(express.urlencoded({ extended: true, limit: '15mb' }));

  // Optional remote bearer token guard when CREATION_STUDIO_AUTH_TOKEN is configured
  const authToken = process.env.CREATION_STUDIO_AUTH_TOKEN?.trim();
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (!authToken) {
      next();
      return;
    }
    const header = req.headers.authorization || '';
    if (header === `Bearer ${authToken}`) {
      next();
      return;
    }
    res.status(401).json({ error: 'Unauthorized: valid Bearer token required' });
  });

  // Serve workspace media/thumbnails and exported files safely
  app.use('/studio-files/workspace', express.static(WORKSPACE_DIR, { dotfiles: 'deny' }));
  app.use('/studio-files/exports', express.static(EXPORTS_DIR, { dotfiles: 'deny' }));

  app.use('/api', createApiRouter());

  // Error middleware for multer & JSON routes
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(400).json({ error: err.message || 'Bad request' });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`CREATION STUDIO (YoungKush Studio M.A.) listening on http://0.0.0.0:${port}`);
    seedInitialStudioData().catch((err) => {
      console.error('Seed warning:', err);
    });
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
