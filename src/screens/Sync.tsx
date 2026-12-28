import { useEffect, useState } from 'react';
import { TopBar, KV } from '../ui/components';
import { syncConfigured } from '../sync/config';
import { changePassword, endRecovery, explainSyncError, requestReset, firstSync, firstSyncKeepLocal, firstSyncPlan, signIn, signOut, signUp, syncNow, useSync } from '../sync';
import { fmtDate } from '../lib/dates';

type Step = 'email' | 'link' | 'conflict' | 'done';

const STATUS: Record<string, string> = {
  idle: 'Синхронизировано', syncing: 'Синхронизирую…', offline: 'Нет интернета — отправлю позже', error: 'Ошибка', 'needs-link': 'Подключение не завершено', 'signed-out': 'Не подключено', off: 'Не настроено',
};

const time = (iso?: string) => (iso ? `${fmtDate(iso.slice(0, 10))}, ${new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}` : '—');

export default function SyncScreen() {
  const s = useSync();
  const linked = s.status === 'idle' || s.status === 'syncing' || s.status === 'offline' || (s.status === 'error' && !!s.lastAt);
  const [step, setStep] = useState<Step>(s.status === 'needs-link' ? 'link' : 'email');
  const [email, setEmail] = useState(s.email ?? '');
  const [pass, setPass] = useState('');
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => { if (s.status === 'needs-link' && step === 'email') setStep('link'); }, [s.status, step]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr('');
    try { await fn(); } catch (e) { setErr(explainSyncError(e)); } finally { setBusy(false); }
  };

  const finish = async () => {
    const plan = await firstSyncPlan();
    if (plan === 'conflict') { setStep('conflict'); return; }
    if (plan === 'resume') await syncNow(); else await firstSync(plan === 'download');
    setStep('done');
  };

  if (!syncConfigured()) {
    return (
      <div className="screen"><TopBar title="Облако" back />
        <main className="content"><p className="muted">Синхронизация ещё не настроена: в приложении нет адреса проекта Supabase. После настройки здесь появится вход.</p></main>
      </div>
    );
  }

  if (s.recovery) {
    return (
      <div className="screen">
        <TopBar title="Новый пароль" back />
        <main className="content">
          <p className="muted" style={{ margin: 0 }}>Аккаунт: <b>{s.email}</b>. Придумайте новый пароль.</p>
          <section className="card"><NewPassword email={s.email} onDone={() => { endRecovery(); setInfo('Пароль изменён.'); }} /></section>
        </main>
      </div>
    );
  }

  if (linked && step !== 'conflict') {
    return (
      <div className="screen">
        <TopBar title="Облако" back />
        <main className="content">
          <section className="card" style={{ gap: 0, paddingTop: 4, paddingBottom: 4 }}>
            <KV k="Статус" v={<span className={s.status === 'error' ? 'neg' : s.status === 'idle' ? 'pos' : ''}>{STATUS[s.status]}</span>} />
            <KV k="Аккаунт" v={s.email ?? '—'} />
            <KV k="Последняя синхронизация" v={time(s.lastAt)} />
          </section>
          {s.error && <p className="caption" style={{ color: 'var(--accent)' }}>{s.error}</p>}
          <p className="caption">Каждое изменение уходит в Supabase через несколько секунд, а при открытии приложения забираются изменения с других устройств. Данные в Supabase видны только после входа в ваш аккаунт; ключ Claude API остаётся на телефоне.</p>
          <PasswordCard email={s.email} />
          <button className="btn" disabled={s.status === 'syncing'} onClick={() => syncNow()}>{s.status === 'syncing' ? 'Синхронизирую…' : 'Синхронизировать сейчас'}</button>
          <button className="btn ghost small" onClick={async () => { if (confirm('Отключить облако на этом телефоне? Данные останутся и здесь, и в облаке.')) { await signOut(); setStep('email'); } }}>Выйти на этом устройстве</button>
        </main>
      </div>
    );
  }

  return (
    <div className="screen">
      <TopBar title="Облако" back />
      <main className="content">
        {step === 'email' && (
          <>
            <p className="muted" style={{ margin: 0 }}>Данные сохраняются на телефоне и копируются в облако Supabase. Новый телефон — войдите, и всё загрузится.</p>
            <div className="seg" role="tablist" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button className="chip" style={{ minHeight: 44 }} aria-pressed={mode === 'in'} onClick={() => { setMode('in'); setErr(''); setInfo(''); }}>Есть аккаунт</button>
              <button className="chip" style={{ minHeight: 44 }} aria-pressed={mode === 'up'} onClick={() => { setMode('up'); setErr(''); setInfo(''); }}>Первый раз — создать</button>
            </div>
            <label className="field"><span>Email</span><input className="input" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value.trim())} placeholder="you@example.com" /></label>
            <label className="field"><span>{mode === 'up' ? 'Придумайте пароль (минимум 8 символов)' : 'Пароль'}</span><input className="input" type="password" autoComplete={mode === 'up' ? 'new-password' : 'current-password'} value={pass} onChange={(e) => setPass(e.target.value)} /></label>
            {mode === 'up' && <p className="caption" style={{ margin: 0 }}>Этим паролем вы будете входить на новом телефоне. Сохраните его в «Пароли» iPhone — Safari предложит сам.</p>}
            <button className="btn" disabled={busy || !/^\S+@\S+\.\S+$/.test(email) || pass.length < (mode === 'up' ? 8 : 1)}
              onClick={() => run(async () => {
                setInfo('');
                if (mode === 'in') { await signIn(email, pass); await finish(); return; }
                if (await signUp(email, pass)) await finish();
                else { setMode('in'); setInfo('Аккаунт создан. Откройте письмо от Supabase, нажмите ссылку подтверждения, вернитесь сюда и нажмите «Войти».'); }
              })}>
              {busy ? 'Подключаю…' : mode === 'in' ? 'Войти' : 'Создать аккаунт'}
            </button>
            {mode === 'in' && <button className="link" style={{ minHeight: 44 }} disabled={busy} onClick={() => run(async () => {
              setInfo('');
              if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Сначала введите email аккаунта в поле выше');
              await requestReset(email);
              setInfo(`Если аккаунт ${email} есть, на него придёт письмо от Supabase со ссылкой. Откройте её, задайте новый пароль — и входите. Проверьте и «Спам».`);
            })}>Забыли пароль?</button>}
            {s.linkError && !info && <p className="caption" role="alert" style={{ margin: 0, color: 'var(--accent)' }}>{s.linkError}</p>}
            {info && <p className="caption pos" role="status" style={{ margin: 0 }}>{info}</p>}
          </>
        )}
        {step === 'link' && (
          <>
            {info && <p className="pos" role="status" style={{ margin: 0, fontWeight: 700 }}>{info}</p>}
            <p className="muted" style={{ margin: 0 }}>Вы вошли{s.email ? ` как ${s.email}` : ''}. Осталось связать этот телефон с облаком.</p>
            <button className="btn" disabled={busy} onClick={() => run(finish)}>{busy ? 'Подключаю…' : 'Подключить облако'}</button>
          </>
        )}
        {step === 'conflict' && (
          <>
            <div style={{ fontWeight: 800, fontSize: 20 }}>В облаке уже есть данные</div>
            <p className="muted" style={{ margin: 0 }}>На этом телефоне тоже есть счета или операции. Объединить их нельзя — выберите, какие данные главные.</p>
            <button className="btn" disabled={busy} onClick={() => run(async () => { await firstSyncKeepLocal(); setStep('done'); })}>{busy ? 'Отправляю…' : 'Оставить данные этого телефона'}</button>
            <p className="caption" style={{ margin: 0 }}>Облачная копия заменится данными с этого телефона. Выбирайте, если все ваши записи — здесь.</p>
            <button className="btn ghost" disabled={busy} onClick={() => run(async () => { await firstSync(true); setStep('done'); })}>{busy ? 'Загружаю…' : 'Заменить данными из облака'}</button>
            <p className="caption" style={{ margin: 0 }}>Данные этого телефона сотрутся. Если здесь есть что-то важное, сначала сохраните резервную копию в Настройках.</p>
            <button className="btn ghost small" disabled={busy} onClick={async () => { await signOut(); setStep('email'); }}>Отмена</button>
          </>
        )}
        {step === 'done' && <p className="pos" style={{ fontWeight: 700 }}>Облако подключено.</p>}
        {err && <p className="caption" role="alert" style={{ color: 'var(--accent)' }}>{err}</p>}
      </main>
    </div>
  );
}

/** Поле «новый пароль»: старый не нужен */
function NewPassword({ email, onDone }: { email?: string; onDone: () => void }) {
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function save() {
    setBusy(true); setErr('');
    try { await changePassword(pass); onDone(); } catch (e) { setErr(explainSyncError(e)); } finally { setBusy(false); }
  }
  return (
    <form style={{ display: 'flex', flexDirection: 'column', gap: 12 }} onSubmit={(e) => { e.preventDefault(); if (pass.length >= 8 && !busy) void save(); }}>
      <input type="text" autoComplete="username" value={email ?? ''} readOnly hidden />
      <label className="field"><span>Новый пароль, не короче 8 символов</span>
        <input className="input" type="text" autoComplete="new-password" autoCapitalize="off" autoCorrect="off" spellCheck={false} value={pass} onChange={(e) => setPass(e.target.value)} /></label>
      <p className="caption" style={{ margin: 0 }}>Старый пароль не нужен. Данные не изменятся. Запишите новый пароль: он виден только сейчас.</p>
      <button className="btn small" disabled={busy || pass.length < 8}>{busy ? 'Сохраняю…' : 'Сохранить пароль'}</button>
      {err && <p role="alert" className="caption" style={{ margin: 0, color: 'var(--accent)' }}>{err}</p>}
    </form>
  );
}

/** Забыли пароль — задать новый там, где вход ещё действует */
function PasswordCard({ email }: { email?: string }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <section className="card">
      {open ? <NewPassword email={email} onDone={() => { setOpen(false); setDone(true); }} />
        : <button className="link" style={{ minHeight: 44 }} onClick={() => { setOpen(true); setDone(false); }}>Забыли пароль? Задать новый</button>}
      {done && <p role="status" className="caption pos" style={{ margin: 0 }}>Пароль изменён. На другом устройстве войдите с новым паролем.</p>}
    </section>
  );
}
