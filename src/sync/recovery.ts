/** Ссылка «сбросить пароль» из письма Supabase возвращает в приложение с ключами входа в адресе (#access_token=…&type=recovery). */
export type Recovery = { access: string; refresh: string } | { error: string };

export function parseRecovery(hash: string): Recovery | null {
  const q = new URLSearchParams(hash.replace(/^#\/?/, ''));
  if (q.get('error') || q.get('error_code')) {
    return { error: q.get('error_code') === 'otp_expired' ? 'Ссылка из письма уже использована или устарела. Запросите новую.' : 'Ссылка из письма не сработала. Запросите новую.' };
  }
  const access = q.get('access_token'), refresh = q.get('refresh_token');
  return q.get('type') === 'recovery' && access && refresh ? { access, refresh } : null;
}

let pending: Recovery | null = null;
/** До запуска роутера: забрать ключи и сразу убрать их из адреса и истории */
export function captureRecovery() {
  pending = parseRecovery(location.hash);
  if (pending) history.replaceState(null, '', `${location.pathname}#/sync`);
}
export const takeRecovery = () => { const p = pending; pending = null; return p; };
