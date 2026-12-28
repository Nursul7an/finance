import { useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { KV, Segmented, Sheet, TopBar, useToast } from '../ui/components';
import { useData } from '../ui/useData';
import { db, DEFAULT_GOAL, DEFAULT_MODEL, TABLES, ensureSeed } from '../db/db';
import { saveGoal, saveSettings, takeSnapshot } from '../db/repo';
import { decryptBackup, dumpAll, encryptBackup, restoreAll, shareFile } from '../lib/backup';
import { remindersIcs } from '../lib/ics';
import { fmtDec, fmtMoney, parseAmountInput, rateToInt, fmtNum } from '../lib/money';
import { fmtDate, isoDate } from '../lib/dates';
import { STRUCTURE, type Data } from '../engine';
import { signOut, useSync, type SyncStatus } from '../sync';
import { UpdateCard } from '../ui/UpdateCard';
import { diagReport } from '../lib/diag';

const SYNC_LABEL: Record<SyncStatus, string> = { off: 'Не настроено', 'signed-out': 'Не подключено', 'needs-link': 'Завершите подключение', idle: 'Синхронизировано', syncing: 'Синхронизирую…', offline: 'Ждёт интернета', error: 'Ошибка синхронизации' };
import type { Currency, StructureClass } from '../db/types';

export default function Settings() {
  const d = useData();
  if (!d) return null;
  return <SettingsBody d={d} />;
}

const S_LABEL: Record<StructureClass, string> = { business: 'Бизнес', savings: 'Сбережения', investments: 'Инвестиции', liquidity: 'Ликвидность' };

function SettingsBody({ d }: { d: Data }) {
  const sync = useSync();
  const [toast, show] = useToast();
  const s = d.settings;
  const goal = d.goal ?? DEFAULT_GOAL;
  const [rate, setRate] = useState(fmtDec(s.rate / 10_000, 2));
  const [infl, setInfl] = useState(fmtDec(s.inflation * 100, 1));
  const [key, setKey] = useState(s.apiKey ?? '');
  const [model, setModel] = useState(s.model || DEFAULT_MODEL);
  const [sr, setSr] = useState(String(Math.round(goal.savingsRateTarget * 100)));
  const [passive, setPassive] = useState(String(Math.round(goal.passiveTargetUsd / 100)));
  const [ret, setRet] = useState(fmtDec(goal.expectedRealReturn * 100, 1));
  const [struct, setStruct] = useState<Record<StructureClass, string>>(Object.fromEntries(STRUCTURE.map((k) => [k, String(goal.structure[k])])) as Record<StructureClass, string>);
  const [sheet, setSheet] = useState<null | 'export' | 'import'>(null);
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const num = (v: string) => Number(v.replace(',', '.').replace(/\s/g, ''));
  const structSum = STRUCTURE.reduce((a, k) => a + (num(struct[k]) || 0), 0);

  async function saveMain() {
    const r = num(rate), i = num(infl);
    if (!(r > 0) || !(i >= 0)) { show('Проверьте курс и инфляцию'); return; }
    await saveSettings({ rate: rateToInt(r), inflation: i / 100, apiKey: key.trim() || undefined, model: model.trim() || DEFAULT_MODEL });
    await takeSnapshot();
    show('Сохранено');
  }
  async function saveTargets() {
    if (structSum !== 100) { show('Структура должна давать 100%'); return; }
    await saveGoal({
      ...goal, savingsRateTarget: num(sr) / 100, passiveTargetUsd: Math.round(num(passive) * 100), expectedRealReturn: num(ret) / 100,
      structure: Object.fromEntries(STRUCTURE.map((k) => [k, num(struct[k])])) as Record<StructureClass, number>,
    });
    show('Цели сохранены');
  }
  async function doExport() {
    if (pass.length < 6 || pass !== pass2) return;
    setBusy(true);
    try {
      const text = await encryptBackup(pass, await dumpAll());
      const res = await shareFile(`finance-${isoDate()}.finance`, text, 'application/octet-stream');
      if (res !== 'cancelled') { await saveSettings({ lastBackupAt: new Date().toISOString() }); show('Копия готова — сохраните её в Файлы → iCloud Drive'); setSheet(null); }
    } finally { setBusy(false); setPass(''); setPass2(''); }
  }
  async function doImport() {
    if (!file || !pass) return;
    setBusy(true);
    try {
      const data = await decryptBackup(pass, await file.text());
      const hasData = (await db.transactions.count()) + (await db.wallets.count()) > 0;
      if (hasData && !confirm('Заменить все данные на телефоне данными из копии?')) return;
      await restoreAll(data);
      await ensureSeed();
      show('Данные восстановлены');
      setSheet(null);
    } catch (e) {
      show((e as Error).message);
    } finally { setBusy(false); setPass(''); }
  }
  async function wipe() {
    if (!confirm(sync.status === 'signed-out' || sync.status === 'off' ? 'Удалить все данные с этого телефона? Без резервной копии их не вернуть.' : 'Удалить данные с этого телефона? Облако отключится на нём, данные в облаке останутся.')) return;
    if (!confirm('Точно удалить всё?')) return;
    // сначала отключаем облако, иначе синхронизация сочтёт всё удалённым и сотрёт копию в облаке
    await signOut();
    await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => { for (const t of TABLES) await db.table(t).clear(); });
    await ensureSeed();
    location.hash = '#/';
  }

  return (
    <div className="screen">
      <TopBar title="Настройки" back eye={false} />
      <main className="content">
        <UpdateCard />
        <section className="card">
          <div className="label">Курс и инфляция</div>
          <label className="field"><span>Курс доллара, сом за $1</span><input className="input" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></label>
          <label className="field"><span>Инфляция в год, %</span><input className="input" inputMode="decimal" value={infl} onChange={(e) => setInfl(e.target.value)} /></label>
          <div className="label" style={{ marginTop: 8 }}>Финансист (Claude API)</div>
          <label className="field"><span>Ключ API</span><input className="input" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…" /></label>
          <label className="field"><span>Модель</span><input className="input" value={model} onChange={(e) => setModel(e.target.value)} autoCapitalize="off" autoCorrect="off" /></label>
          <p className="caption" style={{ margin: 0 }}>Ключ хранится только на этом телефоне (в облако не копируется) и уходит напрямую в Anthropic. Если телефон потерян — отзовите ключ в console.anthropic.com. Модель по умолчанию — {DEFAULT_MODEL}; на случай отказа модели включён серверный запасной вариант.</p>
          <button className="btn small" onClick={saveMain}>Сохранить</button>
        </section>

        <section className="card" style={{ gap: 0, paddingTop: 4, paddingBottom: 4 }}>
          <KV k="Цель капитала" v={`${fmtMoney(goal.targetUsd, 'USD')} к ${goal.year}`} to="/goal" />
          <KV k="Садака в месяц" v={s.sadaqa ? fmtMoney(s.sadaqa.amount, s.sadaqa.currency) : 'не задана'} to="/sadaqa" />
          <KV k="Зекет" v="расчёт" to="/zakat" />
          <KV k="Счета" v={String(d.wallets.filter((w) => !w.archived).length)} to="/wallets" />
          <KV k="Активы" v={String(d.assets.filter((a) => !a.sold).length)} to="/assets" />
          <KV k="Долги" v={String(d.debts.filter((x) => !x.closed).length)} to="/debts" />
          <KV k="Бизнесы" v={String(d.businesses.length)} to="/business" />
        </section>

        <section className="card">
          <div className="label">Цели показателей</div>
          <label className="field"><span>Норма сбережений, %</span><input className="input" inputMode="numeric" value={sr} onChange={(e) => setSr(e.target.value)} /></label>
          <label className="field"><span>Пассивный доход-цель, $ в месяц</span><input className="input" inputMode="numeric" value={passive} onChange={(e) => setPassive(e.target.value)} /></label>
          <label className="field"><span>Ожидаемая доходность после инфляции, % в год (для расчёта цели)</span><input className="input" inputMode="decimal" value={ret} onChange={(e) => setRet(e.target.value)} /></label>
          <div className="field"><span className="label">Целевая структура капитала, % (сумма {structSum})</span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {STRUCTURE.map((k) => (
                <label key={k} className="field"><span>{S_LABEL[k]}</span><input className="input" inputMode="numeric" value={struct[k]} onChange={(e) => setStruct({ ...struct, [k]: e.target.value })} /></label>
              ))}
            </div>
          </div>
          <button className="btn small" disabled={structSum !== 100} onClick={saveTargets}>Сохранить цели</button>
        </section>

        <Link className="card" to="/sync" style={{ gap: 4 }}>
          <div className="label">Облако</div>
          <div style={{ fontWeight: 700 }}>{SYNC_LABEL[sync.status]}{sync.email ? ` · ${sync.email}` : ''}</div>
          <div className="muted" style={{ fontSize: 14 }}>{sync.status === 'signed-out' ? 'Копия всех данных в вашем проекте Supabase. Новый телефон — войти по email и паролю, и всё на месте.' : sync.error ?? 'Изменения копируются в Supabase автоматически.'}</div>
        </Link>

        <section className="card">
          <div className="label">Резервная копия</div>
          <div className="muted" style={{ fontSize: 14 }}>{sync.status === 'idle' || sync.status === 'syncing' || sync.status === 'offline' ? 'Данные уже в облаке. Файл-копия — дополнительная страховка.' : 'Без облака данные живут только на этом iPhone.'} Сохраняйте зашифрованную копию в Файлы → iCloud Drive.{s.lastBackupAt ? ` Последняя: ${fmtDate(s.lastBackupAt.slice(0, 10))}.` : ' Копий ещё не было.'}</div>
          <div className="btn-row">
            <button className="btn small" onClick={() => setSheet('export')}>Сохранить копию</button>
            <button className="btn ghost small" onClick={() => setSheet('import')}>Восстановить</button>
          </div>
          <button className="btn ghost small" onClick={() => shareFile('finance-reminders.ics', remindersIcs({ sadaqaDay: s.sadaqa?.day }), 'text/calendar')}>Напоминания в Календарь</button>
        </section>

        <DiagCard />

        <button className="btn danger small" onClick={wipe}>Удалить все данные</button>
        <p className="caption">Finance · данные на устройстве · без рибы</p>
      </main>
      {toast}

      <Sheet open={sheet === 'export'} onClose={() => setSheet(null)} title="Сохранить копию">
        <p className="muted" style={{ margin: 0 }}>Придумайте пароль. Без него копию не открыть — ни вам, ни кому-то ещё.</p>
        <label className="field"><span>Пароль (минимум 6 символов)</span><input className="input" type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="new-password" /></label>
        <label className="field"><span>Повторите пароль</span><input className="input" type="password" value={pass2} onChange={(e) => setPass2(e.target.value)} autoComplete="new-password" /></label>
        <button className="btn" disabled={busy || pass.length < 6 || pass !== pass2} onClick={doExport}>{busy ? 'Шифрую…' : 'Зашифровать и сохранить'}</button>
      </Sheet>
      <Sheet open={sheet === 'import'} onClose={() => setSheet(null)} title="Восстановить из копии">
        <input ref={fileRef} type="file" accept=".finance,application/octet-stream,application/json" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <button className="btn ghost small" onClick={() => fileRef.current?.click()}>{file ? file.name : 'Выбрать файл .finance'}</button>
        <label className="field"><span>Пароль копии</span><input className="input" type="password" value={pass} onChange={(e) => setPass(e.target.value)} /></label>
        <button className="btn" disabled={busy || !file || !pass} onClick={doImport}>{busy ? 'Расшифровываю…' : 'Восстановить'}</button>
      </Sheet>
    </div>
  );
}

export function SadaqaScreen() {
  const d = useData();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const onboarding = params.get('onboarding') === '1';
  const [amount, setAmount] = useState<string | null>(null);
  const [currency, setCurrency] = useState<Currency | null>(null);
  const [day, setDay] = useState<string | null>(null);
  if (!d) return null;
  const plan = d.settings.sadaqa;
  const a = amount ?? (plan ? fmtNum(plan.amount).replace(/ /g, ' ') : '');
  const c = currency ?? plan?.currency ?? 'KGS';
  const dd = day ?? String(plan?.day ?? 25);
  const v = parseAmountInput(a);
  async function save() {
    if (!v) return;
    await saveSettings({ sadaqa: { amount: v, currency: c, day: Math.min(28, Math.max(1, Number(dd) || 25)) }, steps: { ...d!.settings.steps, sadaqa: true } });
    if (onboarding) nav('/'); else nav(-1);
  }
  async function skip() {
    await saveSettings({ steps: { ...d!.settings.steps, sadaqa: true } });
    nav('/');
  }
  return (
    <div className="screen">
      <TopBar title="Садака в месяц" back eye={false} />
      <main className="content">
        <p className="muted" style={{ margin: 0 }}>Фиксированная сумма каждый месяц. Выплаты вносите как расход в категории «Садака» — приложение покажет план и факт. Финансист никогда не предлагает сокращать садаку.</p>
        <Segmented<Currency> value={c} onChange={setCurrency} label="Валюта" options={[{ value: 'KGS', label: 'Сом' }, { value: 'USD', label: 'Доллар' }]} />
        <label className="field"><span>Сумма в месяц</span><input className="input big" inputMode="decimal" value={a} onChange={(e) => setAmount(e.target.value)} placeholder="5 000" /></label>
        <label className="field"><span>Напомнить, если не выплачена к числу</span><input className="input" inputMode="numeric" value={dd} onChange={(e) => setDay(e.target.value)} /></label>
        {plan && <Link className="btn ghost small" to="/add?type=expense&cat=sadaqa">Внести выплату садаки</Link>}
      </main>
      <div className="bottom-actions">
        <button className="btn" disabled={!v} onClick={save}>Сохранить</button>
        {onboarding && <button className="btn ghost small" onClick={skip}>Пропустить</button>}
      </div>
    </div>
  );
}

function DiagCard() {
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  return (
    <section className="card">
      <div className="label">Диагностика</div>
      <div className="muted" style={{ fontSize: 14 }}>Если что-то не сохраняется — сформируйте отчёт и пришлите его разработчику. Сумм и названий в отчёте нет.</div>
      <button className="btn ghost small" onClick={async () => { setText(await diagReport()); setCopied(false); }}>Сформировать отчёт</button>
      {text && (
        <>
          <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 12, margin: 0, padding: 10, background: 'var(--surface-2, rgba(255,255,255,.04))', borderRadius: 10 }}>{text}</pre>
          <button className="btn small" onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); } }}>{copied ? 'Скопировано' : 'Скопировать отчёт'}</button>
        </>
      )}
    </section>
  );
}
