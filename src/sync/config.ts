/**
 * Адрес проекта Supabase и публичный ключ (anon / publishable). Их можно хранить в коде: доступ к данным
 * закрыт входом и правилами RLS (только владелец видит свои строки).
 * Секретный ключ (service_role) сюда никогда не кладём.
 */
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL ?? '';
export const SUPABASE_ANON_KEY: string = import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';
export const syncConfigured = () => !!SUPABASE_URL && !!SUPABASE_ANON_KEY;
