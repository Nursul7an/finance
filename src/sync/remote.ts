/** Сервер синхронизации. Записи лежат в одной таблице records: таблица, id, шифротекст, номер изменения seq. */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Vault } from './crypto';

export interface RemoteRow { tbl: string; id: string; data: string | null; deleted: boolean; seq: number }
export interface PushRow { tbl: string; id: string; data: string | null; deleted: boolean }

export interface Remote {
  /** Изменения после seq по порядку, не больше limit */
  pull(after: number, limit: number): Promise<RemoteRow[]>;
  push(rows: PushRow[]): Promise<void>;
  /** Есть ли на сервере хоть одна живая запись */
  hasData(): Promise<boolean>;
  getVault(): Promise<Vault | null>;
  putVault(v: Vault): Promise<void>;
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

  async getVault(): Promise<Vault | null> {
    const { data, error } = await this.sb.from('vault').select('salt,iter,check').maybeSingle();
    if (error) throw error;
    return (data as Vault | null) ?? null;
  }

  async putVault(v: Vault): Promise<void> {
    const { error } = await this.sb.from('vault').insert({ ...v, user_id: this.userId });
    if (error) throw error;
  }
}

/** Сервер в памяти — для тестов: ведёт себя как таблица records с seq */
export class MemoryRemote implements Remote {
  rows = new Map<string, RemoteRow>();
  vault: Vault | null = null;
  private seq = 0;
  async pull(after: number, limit: number) {
    return [...this.rows.values()].filter((r) => r.seq > after).sort((a, b) => a.seq - b.seq).slice(0, limit).map((r) => ({ ...r }));
  }
  async push(rows: PushRow[]) {
    for (const r of rows) this.rows.set(`${r.tbl}/${r.id}`, { ...r, seq: ++this.seq });
  }
  async hasData() { return [...this.rows.values()].some((r) => !r.deleted); }
  async getVault() { return this.vault; }
  async putVault(v: Vault) { this.vault = v; }
}
