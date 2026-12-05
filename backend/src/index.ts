import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { assistantRoutes } from './routes/assistant.js';
import { exportsRoutes } from './routes/exports.js';

const app = new Hono();

app.use('/api/*', cors());
app.get('/api/health', (c) => c.json({ status: 'ok', service: 'telebp-assistant' }));
app.route('/api/assistant', assistantRoutes);
app.route('/api/exports', exportsRoutes);

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`Tele-BP backend listening on http://localhost:${info.port}`);
});
