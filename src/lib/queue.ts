import { db } from '../db/db';
import { getSettings } from '../db/repo';

let running = false;

/** Распознаёт черновики, сохранённые без сети. Запускается при старте и при появлении сети. */
export async function processQueue(): Promise<void> {
  if (running || !navigator.onLine) return;
  const s = await getSettings();
  if (!s.apiKey) return;
  running = true;
  try {
    const items = await db.queue.where('status').anyOf('waiting', 'parsing').toArray();
    if (!items.length) return;
    const [categories, businesses, wallets, debts] = await Promise.all([
      db.categories.toArray(), db.businesses.toArray(), db.wallets.toArray(), db.debts.toArray(),
    ]);
    const ctx = { categories, businesses, wallets, debts };
    const { parseReceipt, parseText } = await import('../ai/parse');
    for (const it of items) {
      await db.queue.update(it.id!, { status: 'parsing' });
      try {
        const draft = it.kind === 'photo' ? await parseReceipt(it.image!, ctx) : await parseText(it.text!, ctx);
        await db.queue.update(it.id!, { status: 'ready', draft });
      } catch (e) {
        const reason = (e as { reason?: string }).reason;
        if (reason === 'offline' || reason === 'rate') { await db.queue.update(it.id!, { status: 'waiting' }); break; }
        await db.queue.update(it.id!, { status: 'error', error: (e as Error).message });
      }
    }
  } finally {
    running = false;
  }
}
