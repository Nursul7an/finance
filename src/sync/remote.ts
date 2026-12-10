/** Сервер синхронизации. Записи лежат в одной таблице records: таблица, id, данные (jsonb), номер изменения seq. */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface RemoteRow { tbl: string; id: string; data: unknown; deleted: boolean; seq: number }
export interface PushRow { tbl: string; id: string; data: unknown; deleted: boolean }

export interface Remote {
  /** Изменения после seq по порядку, не больше limit */
  pull(after: number, limit: number): Promise<RemoteRow[]>;
  push(rows: PushRow[]): Promise<void>;
  /** Есть ли на сервере хоть одна живая запись */
  hasData(): Promise<boolean>;
}

export class SupabaseRemote implements Remote {
  constructor(private sb: SupabaseClient, private userId: string) {}

  async pull(after: number, limit: number): Promise<RemoteRow[]> {
    const { data, error } = await this.sb.from('records').select('tbl,id,data,deleted,seq').gt('seq', after).order('seq').limit(limit);
    if (error) throw error;
    return (data ?? []) as RemoteRow[];
  }

  async push(rows: PushRow[]): Promise<void> {
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200).map((r) => ({ ...r, user_id: this.userId }));
      const { error } = await this.sb.from('records').upsert(chunk, { onConflict: 'user_id,tbl,id' });
      if (error) throw error;
    }
  }

  async hasData(): Promise<boolean> {
    const { count, error } = await this.sb.from('records').select('id', { count: 'exact', head: true }).eq('deleted', false);
    if (error) throw error;
    return (count ?? 0) > 0;
  }

}

/** Сервер в памяти — для тестов: ведёт себя как таблица records с seq */
export class MemoryRemote implements Remote {
  rows = new Map<string, RemoteRow>();
  private seq = 0;
  async pull(after: number, limit: number) {
    return [...this.rows.values()].filter((r) => r.seq > after).sort((a, b) => a.seq - b.seq).slice(0, limit).map((r) => ({ ...r }));
  }
  async push(rows: PushRow[]) {
    for (const r of rows) this.rows.set(`${r.tbl}/${r.id}`, { ...r, data: r.data == null ? null : JSON.parse(JSON.stringify(r.data)), seq: ++this.seq });
  }
  async hasData() { return [...this.rows.values()].some((r) => !r.deleted); }
}
