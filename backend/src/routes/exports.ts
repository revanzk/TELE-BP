import { Hono } from 'hono';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

const SaveCsvSchema = z.object({
  filename: z.string().min(1).max(160),
  csvContent: z.string().min(1),
});

function getExportsDir(): string {
  return process.env.EXPORTS_DIR || path.resolve(process.cwd(), '..', 'exports');
}

function sanitizeCsvFilename(rawName: string): string {
  const base = path.basename(rawName.trim());
  const safe = base.replace(/[^a-zA-Z0-9._-]/g, '_');
  const withExt = safe.toLowerCase().endsWith('.csv') ? safe : `${safe}.csv`;
  return withExt === '.csv' ? `telebp_${Date.now()}.csv` : withExt;
}

export const exportsRoutes = new Hono();

exportsRoutes.post('/csv', async (c) => {
  try {
    const body = await c.req.json();
    const parsed = SaveCsvSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ ok: false, error: 'Payload CSV tidak valid' }, 400);
    }

    const dir = getExportsDir();
    await fs.mkdir(dir, { recursive: true });

    const safeFilename = sanitizeCsvFilename(parsed.data.filename);
    const fullPath = path.join(dir, safeFilename);

    await fs.writeFile(fullPath, parsed.data.csvContent, 'utf-8');
    const stat = await fs.stat(fullPath);

    return c.json({
      ok: true,
      filename: safeFilename,
      path: fullPath,
      sizeBytes: stat.size,
    });
  } catch (err) {
    return c.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal menyimpan file CSV',
      },
      500,
    );
  }
});

exportsRoutes.get('/csv', async (c) => {
  try {
    const dir = getExportsDir();
    await fs.mkdir(dir, { recursive: true });

    const entries = await fs.readdir(dir, { withFileTypes: true });
    const csvFiles = await Promise.all(
      entries
        .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.csv'))
        .map(async (entry) => {
          const fullPath = path.join(dir, entry.name);
          const stat = await fs.stat(fullPath);
          return {
            filename: entry.name,
            sizeBytes: stat.size,
            modifiedAt: stat.mtime.toISOString(),
            mtimeMs: stat.mtimeMs,
          };
        }),
    );

    csvFiles.sort((a, b) => b.mtimeMs - a.mtimeMs);

    return c.json({
      ok: true,
      files: csvFiles.map(({ filename, sizeBytes, modifiedAt }) => ({
        filename,
        sizeBytes,
        modifiedAt,
      })),
    });
  } catch (err) {
    return c.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal membaca daftar CSV',
      },
      500,
    );
  }
});

exportsRoutes.get('/csv/:filename', async (c) => {
  try {
    const dir = getExportsDir();
    const safeFilename = sanitizeCsvFilename(c.req.param('filename'));
    const fullPath = path.join(dir, safeFilename);

    const content = await fs.readFile(fullPath, 'utf-8');
    return new Response(content, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${safeFilename}"`,
      },
    });
  } catch {
    return c.json({ ok: false, error: 'File CSV tidak ditemukan' }, 404);
  }
});
