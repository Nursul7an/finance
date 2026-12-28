import { DebtPurpose, ownerFields, ownerLabel, ownerOf } from '../ui/DebtPurpose';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CloseBar, KV, Missing, Money, Picker, Segmented, useToast } from '../ui/components';
import { IconCamera, IconMic, IconSpark } from '../ui/icons';
import { useData, useOnline } from '../ui/useData';
import { db } from '../db/db';
import { addDebtWithMoney, addTransaction, debtLeft, settleDebt, takeSnapshot } from '../db/repo';
import { downscale } from '../lib/image';
import { convert, fmtNum, parseAmountInput } from '../lib/money';
import { fmtDate, isoDate, addDays } from '../lib/dates';
import { INCOME_KIND } from '../lib/txview';
import { debtRemaining, isPassive, walletBalances, type Data } from '../engine';
import type { Currency, Draft, IncomeKind, Scope, Transaction, TxType, Wallet } from '../db/types';

type Main = 'expense' | 'income' | 'transfer' | 'debt';
type DebtMode = 'debt_take' | 'debt_give' | 'debt_repay' | 'debt_collect';
type Phase = 'idle' | 'reading' | 'failed';

const DEBT_MODES: { value: DebtMode; label: string }[] = [
  { value: 'debt_take', label: 'Взял в долг' },
  { value: 'debt_give', label: 'Дал в долг' },
  { value: 'debt_repay', label: 'Вернул долг' },
  { value: 'debt_collect', label: 'Мне вернули' },
];

const mainOf = (t: TxType): Main => (t.startsWith('debt') ? 'debt' : t === 'income' || t === 'transfer' ? t : 'expense');

export default function Add() {
  const d = useData();
  if (!d) return null;
  if (d.wallets.length === 0) return <NoWallets />;
  return <AddForm d={d} />;
}

function NoWallets() {
  const nav = useNavigate();
  return (
    <div className="screen">
      <CloseBar title="Новая операция" />
      <main className="content">
        <div className="card">
          <div style={{ fontWeight: 800, fontSize: 18 }}>Сначала добавьте счёт</div>
          <div className="muted">Операция списывается со счёта или зачисляется на него: наличные, карта, касса бизнеса.</div>
          <button className="btn" onClick={() => nav('/wallets/new')}>Добавить счёт</button>
        </div>
      </main>
    </div>
  );
}

function AddForm({ d }: { d: Data }) {
  const nav = useNavigate();
  const { id: editId } = useParams();
  const [params] = useSearchParams();
  const online = useOnline();
  const [toast, showToast] = useToast();
  const textRef = useRef<HTMLInputElement>(null);

  const editing = useMemo(() => (editId ? d.txs.find((t) => t.id === Number(editId)) : undefined), [editId, d.txs]);
  const queueId = params.get('queue') ? Number(params.get('queue')) : undefined;

  const [main, setMain] = useState<Main>(() => mainOf((params.get('type') as TxType) || 'expense'));
  const [debtMode, setDebtMode] = useState<DebtMode>(() => (params.get('type')?.startsWith('debt') ? (params.get('type') as DebtMode) : 'debt_take'));
  const [text, setText] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [walletId, setWalletId] = useState<number | undefined>();
  const [toWalletId, setToWalletId] = useState<number | undefined>();
  const [toAmountStr, setToAmountStr] = useState('');
  const [categoryId, setCategoryId] = useState<number | undefined>();
  const [scope, setScope] = useState<Scope>('personal');
  const [businessId, setBusinessId] = useState<number | undefined>();
  const [incomeKind, setIncomeKind] = useState<IncomeKind>('active');
  const [date, setDate] = useState(isoDate());
  const [note, setNote] = useState('');
  const [debtId, setDebtId] = useState<number | undefined>(params.get('debt') ? Number(params.get('debt')) : undefined);
  const [counterparty, setCounterparty] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [debtPurpose, setDebtPurpose] = useState('');
  const [debtFor, setDebtFor] = useState<string | null>(null); // 'personal' | 'b<id>'; null — по счёту
  const [source, setSource] = useState<Transaction['source']>('manual');
  const [confidence, setConfidence] = useState<number | undefined>();
  const [aiFilled, setAiFilled] = useState(false);
  const [touched, setTouched] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [photo, setPhoto] = useState<string | null>(null);
  const [failReason, setFailReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [picker, setPicker] = useState<null | 'category' | 'scope' | 'wallet' | 'to' | 'date' | 'kind' | 'debt' | 'debtFor'>(null);

  const isAsset = !!editing && editing.type.startsWith('asset');
  const type: TxType = isAsset ? editing!.type : main === 'debt' ? debtMode : main;
  const activeWallets = d.wallets.filter((w) => !w.archived);
  const wallet = d.wallets.find((w) => w.id === walletId);
  const toWallet = d.wallets.find((w) => w.id === toWalletId);
  const amount = parseAmountInput(amountStr);
  const currency: Currency = wallet?.currency ?? 'KGS';
  const sadaqa = d.categories.find((c) => c.key === 'sadaqa');

  // выплата от бизнеса, куда я только вложил деньги: в форме выбран бизнес, но доход личный и пассивный
  const passiveBiz = (id?: number) => { const b = id != null ? d.businesses.find((x) => x.id === id) : undefined; return !!b && isPassive(b); };
  const isPayout = main === 'income' && scope === 'business' && passiveBiz(businessId);
  const payoutCategory = (id?: number) => d.categories.find((c) => c.key === (d.businesses.find((x) => x.id === id)?.payout === 'rent' ? 'rent_in' : 'dividends'))?.id;
  const defaultWallet = (sc: Scope, biz?: number, cur?: Currency): Wallet | undefined => {
    if (sc === 'business' && passiveBiz(biz)) sc = 'personal';
    const pool = activeWallets.filter((w) => (sc === 'business' ? w.scope === 'business' && (biz == null || w.businessId === biz) : w.scope === 'personal'));
    // порядок: последний использованный счёт, затем сомовый «на каждый день», затем самый старый
    const lastUsed = new Map<number, string>();
    for (const t of d.txs) if (!lastUsed.has(t.walletId) || (lastUsed.get(t.walletId)! < t.createdAt)) lastUsed.set(t.walletId, t.createdAt);
    const list = [...(pool.length ? pool : activeWallets)].sort((x, y) =>
      (lastUsed.get(y.id!) ?? '').localeCompare(lastUsed.get(x.id!) ?? '')
      || Number(y.currency === 'KGS') - Number(x.currency === 'KGS')
      || x.createdAt.localeCompare(y.createdAt));
    return list.find((w) => cur && w.currency === cur && w.liquid) ?? list.find((w) => cur && w.currency === cur) ?? list.find((w) => w.liquid) ?? list[0];
  };
  /** Если счетов два, «Куда» очевидно */
  const onlyOther = (fromId?: number) => { const rest = activeWallets.filter((w) => w.id !== fromId); return rest.length === 1 ? rest[0].id : undefined; };
  const defaultCategory = (t: TxType, sc: Scope) => {
    const key = t === 'income' ? (sc === 'business' ? 'b_revenue' : 'salary') : sc === 'business' ? 'b_other' : 'other';
    return d.categories.find((c) => c.key === key)?.id;
  };

  // начальное заполнение
  useEffect(() => {
    if (editing) {
      setMain(mainOf(editing.type));
      if (editing.type.startsWith('debt')) setDebtMode(editing.type as DebtMode);
      setAmountStr(fmtNum(editing.amount).replace(/ /g, ' '));
      setWalletId(editing.walletId); setToWalletId(editing.toWalletId);
      setToAmountStr(editing.toAmount != null ? String(editing.toAmount / 100) : '');
      setCategoryId(editing.categoryId); setScope(editing.type === 'income' && passiveBiz(editing.businessId) ? 'business' : editing.scope); setBusinessId(editing.businessId);
      setIncomeKind(editing.incomeKind ?? 'active'); setDate(editing.date); setNote(editing.note ?? '');
      setDebtId(editing.debtId); setSource(editing.source); setConfidence(editing.aiConfidence);
      const own = d.debts.find((x) => x.id === editing.debtId);
      if (own) { setCounterparty(own.counterparty); setDueDate(own.dueDate ?? ''); setDebtFor(ownerOf(own)); setDebtPurpose(own.purpose ?? ''); }
      return;
    }
    const biz = params.get('biz') ? Number(params.get('biz')) : undefined;
    const sc: Scope = biz != null ? 'business' : 'personal';
    const t = (params.get('type') as TxType) || 'expense';
    setScope(sc); setBusinessId(biz);
    const forDebt = d.debts.find((x) => x.id === Number(params.get('debt')));
    const from = activeWallets.find((w) => w.id === Number(params.get('from'))) ?? defaultWallet(sc, biz, forDebt?.currency);
    setWalletId(from?.id);
    if (t === 'transfer') setToWalletId(onlyOther(from?.id));
    const catKey = params.get('cat');
    setCategoryId(catKey ? d.categories.find((c) => c.key === catKey)?.id : passiveBiz(biz) ? payoutCategory(biz) : defaultCategory(t, sc));
    if (passiveBiz(biz)) setIncomeKind('passive');
    if (catKey === 'sadaqa' && d.settings.sadaqa) {
      const w = defaultWallet('personal', undefined, d.settings.sadaqa.currency);
      setWalletId(w?.id);
      setAmountStr(String(Math.round(convert(d.settings.sadaqa.amount, d.settings.sadaqa.currency, w?.currency ?? 'KGS', d.settings.rate) / 100)));
      setNote('Садака');
    }
    if (catKey === 'zakat') {
      const w = defaultWallet('personal', undefined, 'KGS');
      const sum = Number(params.get('sum'));
      setWalletId(w?.id);
      if (sum > 0) setAmountStr(fmtNum(convert(sum, 'KGS', w?.currency ?? 'KGS', d.settings.rate)).replace(/\u00a0/g, ' '));
      setNote('Зекет');
    }
    if (queueId) {
      db.queue.get(queueId).then((it) => {
        if (!it) return;
        if (it.text) setText(it.text);
        if (it.image) setPhoto(it.image);
        setSource(it.kind === 'photo' ? 'photo' : 'text');
        if (it.draft) applyDraft(it.draft);
        else if (it.status === 'error') { setPhase('failed'); setFailReason(it.error ?? ''); }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.id, queueId]);

  // при смене типа — подходящая категория
  const switchMain = (m: Main) => {
    setMain(m); setTouched(true);
    if (m === 'transfer' && toWalletId == null) setToWalletId(onlyOther(walletId));
    if (m !== 'income' && scope === 'business' && passiveBiz(businessId)) {
      // в вложение можно только получать выплаты — расход и прочее идут как личные
      setScope('personal'); setBusinessId(undefined);
      if (m === 'expense') setCategoryId(defaultCategory(m, 'personal'));
      return;
    }
    if (m === 'income' && scope === 'business' && passiveBiz(businessId)) { setCategoryId(payoutCategory(businessId)); setIncomeKind('passive'); return; }
    if (m === 'expense' || m === 'income') setCategoryId(defaultCategory(m, scope));
  };

  function applyDraft(dr: Draft) {
    setMain(mainOf(dr.type));
    if (dr.type.startsWith('debt')) setDebtMode(dr.type as DebtMode);
    const sc = dr.scope ?? 'personal';
    setScope(sc); setBusinessId(dr.businessId);
    const w = (dr.walletId && d.wallets.find((x) => x.id === dr.walletId)) || defaultWallet(sc, dr.businessId, dr.currency);
    setWalletId(w?.id);
    if (dr.amount != null && w) {
      const a = convert(dr.amount, dr.currency ?? w.currency, w.currency, d.settings.rate);
      const r = Math.round(a);
      setAmountStr(r % 100 === 0 ? fmtNum(r).replace(/\u00A0/g, ' ') : String(r / 100).replace('.', ','));
    }
    const cat = dr.categoryId ?? defaultCategory(dr.type, sc);
    setCategoryId(cat);
    if (dr.incomeKind) setIncomeKind(dr.incomeKind);
    if (dr.date) setDate(dr.date);
    if (dr.note) setNote(dr.note);
    if (dr.counterparty) {
      setCounterparty(dr.counterparty);
      const match = d.debts.find((x) => !x.closed && x.counterparty.toLowerCase().startsWith(dr.counterparty!.toLowerCase().slice(0, 4)));
      if (match) setDebtId(match.id);
    }
    setConfidence(dr.confidence);
    setAiFilled(true);
    setTouched(false);
  }

  const ctx = () => ({ categories: d.categories, businesses: d.businesses, wallets: d.wallets, debts: d.debts });
  const canAi = online && !!d.settings.apiKey;

  async function recognizeText() {
    if (!text.trim()) return;
    if (!canAi) {
      await db.queue.add({ kind: 'text', text: text.trim(), createdAt: new Date().toISOString(), status: 'waiting' });
      showToast(d.settings.apiKey ? 'Нет сети — сохранено в очередь' : 'Нет ключа API — сохранено в очередь');
      setTimeout(() => nav('/operations'), 700);
      return;
    }
    setBusy(true);
    try {
      const { parseText } = await import('../ai/parse');
      applyDraft(await parseText(text.trim(), ctx()));
      setSource('text');
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    let dataUrl: string;
    try { dataUrl = await downscale(file); } catch { showToast('Не удалось открыть фото'); return; }
    setPhoto(dataUrl); setSource('photo');
    if (!canAi) {
      await db.queue.add({ kind: 'photo', image: dataUrl, createdAt: new Date().toISOString(), status: 'waiting' });
      showToast(d.settings.apiKey ? 'Нет сети — фото в очереди' : 'Нет ключа API — фото в очереди');
      setTimeout(() => nav('/operations'), 700);
      return;
    }
    setPhase('reading');
    try {
      const { parseReceipt } = await import('../ai/parse');
      const dr = await parseReceipt(dataUrl, ctx());
      if (!dr.amount || (dr.confidence ?? 1) < 0.2) { setPhase('failed'); setFailReason('Сумма не видна'); return; }
      applyDraft({ ...dr, type: 'expense' });
      setMain('expense');
      setPhase('idle');
    } catch (e) {
      setPhase('failed');
      setFailReason((e as { reason?: string }).reason ? (e as Error).message : 'Не удалось прочитать чек');
    }
  }

  function voice() {
    type SR = { lang: string; interimResults: boolean; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void; start: () => void };
    const W = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
    const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!Ctor) {
      textRef.current?.focus();
      showToast('Нажмите микрофон на клавиатуре и продиктуйте');
      return;
    }
    const r = new Ctor();
    r.lang = 'ru-RU';
    r.interimResults = false;
    r.onresult = (e) => setText(e.results[0][0].transcript);
    r.onend = () => setListening(false);
    r.onerror = () => { setListening(false); textRef.current?.focus(); };
    setListening(true);
    r.start();
  }

  const openDebts = d.debts.filter((x) => (!x.closed || x.id === editing?.debtId) && (debtMode === 'debt_repay' ? x.direction === 'i_owe' : x.direction === 'owed_to_me'));
  const needsNewDebt = main === 'debt' && (debtMode === 'debt_take' || debtMode === 'debt_give');
  // по умолчанию долг относится к тому, чей счёт: касса бизнеса → бизнес
  // взял на личный счёт — не угадываем, на что: пользователь выбирает сам
  const debtForPick = debtFor ?? (wallet?.scope === 'business' && wallet.businessId != null ? `b${wallet.businessId}` : debtMode === 'debt_take' ? null : 'personal');
  const debtForValue = debtForPick ?? 'personal';
  const debtForLabel = ownerLabel(ownerFields(debtForValue), d.businesses);
  // остатки до и после — без учёта самой редактируемой операции
  const balBefore = useMemo(() => walletBalances(d.wallets, editing ? d.txs.filter((t) => t.id !== editing.id) : d.txs), [d.wallets, d.txs, editing]);
  const pickedDebt = main === 'debt' && !needsNewDebt ? d.debts.find((x) => x.id === debtId) : undefined;
  const pickedLeft = pickedDebt ? debtRemaining(pickedDebt, editing ? d.txs.filter((t) => t.id !== editing.id) : d.txs, d.settings.rate) : 0;
  const received = main === 'transfer' && wallet && toWallet && amount
    ? (wallet.currency === toWallet.currency ? amount : parseAmountInput(toAmountStr) ?? convert(amount, wallet.currency, toWallet.currency, d.settings.rate)) : 0;
  const goesOut = main === 'expense' || main === 'transfer' || type === 'debt_give' || type === 'debt_repay';
  const shortBy = !isAsset && goesOut && wallet && amount ? amount - (balBefore.get(wallet.id!) ?? 0) : 0;
  const overpay = pickedDebt && wallet && amount ? convert(amount, wallet.currency, pickedDebt.currency, d.settings.rate) - pickedLeft : 0;
  const valid = !!amount && amount > 0 && !!wallet
    && (main !== 'transfer' || (!!toWallet && toWallet.id !== wallet.id))
    && (!needsNewDebt || (!!counterparty.trim() && debtForPick != null))
    && (main !== 'debt' || needsNewDebt || !!debtId);
  const missing = !amountStr.trim() ? 'Введите сумму'
    : amount == null || amount <= 0 ? 'Сумма не распознана — пишите цифрами, например 15000'
    : !wallet ? (activeWallets.length ? 'Выберите счёт' : 'Сначала добавьте счёт')
    : main === 'transfer' && !toWallet ? 'Выберите, куда перевести'
    : main === 'transfer' && toWallet?.id === wallet.id ? '«Откуда» и «Куда» — должны быть разные счета'
    : needsNewDebt && !counterparty.trim() ? (debtMode === 'debt_take' ? 'Укажите, кто дал в долг' : 'Укажите, кому дали в долг')
    : needsNewDebt && debtForPick == null ? 'Выберите, на что долг: личное или бизнес'
    : main === 'debt' && !needsNewDebt && !debtId ? (openDebts.length ? 'Выберите, какой долг' : debtMode === 'debt_repay' ? 'Нет открытых долгов: новый долг — «Взял в долг»' : 'Никто вам не должен: новый долг — «Дал в долг»')
    : null;

  async function save() {
    if (!valid || busy || !wallet || !amount) return;
    setBusy(true);
    try {
      const base: Omit<Transaction, 'id' | 'createdAt'> = {
        type, amount, currency: wallet.currency, rate: d.settings.rate, walletId: wallet.id!, date,
        scope: isPayout ? 'personal' : main === 'expense' || main === 'income' ? scope : wallet.scope,
        businessId: (main === 'expense' || main === 'income') && scope === 'business' ? businessId : undefined,
        categoryId: main === 'expense' || main === 'income' ? categoryId : undefined,
        incomeKind: isPayout ? 'passive' : main === 'income' && scope === 'personal' ? incomeKind : undefined,
        note: note.trim() || undefined,
        source, aiConfidence: confidence, edited: aiFilled ? touched : undefined,
      };
      if (main === 'transfer' && toWallet) {
        base.toWalletId = toWallet.id;
        if (toWallet.currency !== wallet.currency) {
          const manual = parseAmountInput(toAmountStr);
          base.toAmount = manual ?? convert(amount, wallet.currency, toWallet.currency, d.settings.rate);
        }
      }
      if (editing) {
        const nextDebt = main === 'debt' ? (needsNewDebt ? editing.debtId : debtId) : undefined;
        const touchedDebts = [...new Set([editing.debtId, nextDebt])].filter((x): x is number => x != null);
        const before = new Map<number, number | null>();
        for (const x of touchedDebts) before.set(x, await debtLeft(x));
        await db.transactions.update(editing.id!, { ...base, debtId: nextDebt, toAmount: base.toAmount, toWalletId: base.toWalletId });
        if (needsNewDebt && editing.debtId) {
          const debt = d.debts.find((x) => x.id === editing.debtId);
          if (debt) await db.debts.update(debt.id!, {
            // долг мог быть увеличен отдельно — меняем на разницу, а не затираем
            amount: Math.max(0, debt.amount + convert(amount, wallet.currency, debt.currency, d.settings.rate) - convert(editing.amount, editing.currency, debt.currency, d.settings.rate)),
            counterparty: counterparty.trim(), dueDate: dueDate || undefined,
            ...ownerFields(debtForValue), purpose: debtPurpose.trim() || undefined,
          });
        }
        for (const x of touchedDebts) await settleDebt(x, before.get(x) ?? null);
      } else if (needsNewDebt) {
        await addDebtWithMoney({
          direction: type === 'debt_take' ? 'i_owe' : 'owed_to_me', counterparty: counterparty.trim(), purpose: debtPurpose.trim() || note.trim() || undefined,
          amount, currency: wallet.currency, dueDate: dueDate || undefined,
          ...ownerFields(debtForValue),
        }, base);
      } else {
        await addTransaction({ ...base, debtId: main === 'debt' ? debtId : undefined });
        if (main === 'debt' && debtId) await settleDebt(debtId, null);
      }
      if (queueId) await db.queue.delete(queueId);
      await takeSnapshot();
      nav(-1);
    } catch (e) {
      showToast(`Не сохранилось: ${(e as Error).message}`);
      setBusy(false);
    }
  }

  async function remove() {
    if (!editing || !confirm('Удалить операцию?')) return;
    const before = editing.debtId ? await debtLeft(editing.debtId) : null;
    await db.transactions.delete(editing.id!);
    if (editing.debtId) await settleDebt(editing.debtId, before);
    if (editing.debtId && (editing.type === 'debt_take' || editing.type === 'debt_give')) {
      const others = d.txs.filter((t) => t.debtId === editing.debtId && t.id !== editing.id);
      if (others.length === 0) await db.debts.delete(editing.debtId);
    }
    await takeSnapshot();
    nav(-1);
  }

  const touch = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setTouched(true); };
  const catScope: Scope = isPayout ? 'personal' : scope;
  const cats = d.categories.filter((c) => !c.archived && c.kind === (main === 'income' ? 'income' : 'expense') && (c.scope === catScope || c.scope === 'both'));
  const cat = d.categories.find((c) => c.id === categoryId);
  const biz = d.businesses.find((b) => b.id === businessId);
  const debt = d.debts.find((x) => x.id === debtId);
  const scopeOptions = [{ value: 'personal', label: 'Личное' }, ...d.businesses.filter((b) => b.status !== 'closed' && !isPassive(b)).map((b) => ({ value: `b${b.id}`, label: `Бизнес · ${b.name}` }))];
  // для дохода — ещё выплаты от вложений
  const incomeScopeOptions = [...scopeOptions, ...d.businesses.filter((b) => b.status !== 'closed' && isPassive(b)).map((b) => ({ value: `b${b.id}`, label: `Выплата · ${b.name}`, sub: 'вложил деньги — пассивный доход' }))];
  const walletLabel = (w?: Wallet) => (w ? `${w.name}${w.currency === 'USD' ? ' · $' : ''}` : 'Выбрать');
  const walletSub = (w: Wallet) => <>{w.scope === 'business' ? `Бизнес · ${d.businesses.find((b) => b.id === w.businessId)?.name ?? ''}` : 'Личное'} · <Money v={balBefore.get(w.id!) ?? 0} cur={w.currency} /></>;

  if (phase === 'reading') {
    return (
      <div className="screen">
        <CloseBar title="Читаю чек" onClose={() => setPhase('idle')} />
        <main className="content" style={{ alignItems: 'center' }}>
          {photo && <img src={photo} alt="Фото чека" style={{ width: '70%', maxHeight: 380, objectFit: 'cover', borderRadius: 16, opacity: .8 }} />}
          <div className="note" style={{ alignSelf: 'stretch' }}><IconSpark size={20} style={{ color: 'var(--positive)', flex: 'none' }} /><span>Финансист читает сумму, магазин и дату. Обычно это несколько секунд.</span></div>
          <div style={{ alignSelf: 'stretch', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="skel" style={{ height: 46 }} /><div className="skel" style={{ height: 46 }} /><div className="skel" style={{ height: 46 }} />
          </div>
        </main>
      </div>
    );
  }

  if (phase === 'failed') {
    return (
      <div className="screen">
        <CloseBar title="Чек не прочитан" />
        <main className="content">
          {photo && <img src={photo} alt="Фото чека" style={{ width: '100%', maxHeight: 260, objectFit: 'cover', borderRadius: 16, opacity: .6 }} />}
          <div className="note bad"><span>{failReason || 'Фото размыто или сумма не видна.'} Переснимите при хорошем свете или введите сумму вручную.</span></div>
          <div className="capture">
            <label className="photo"><IconCamera />Переснять<input type="file" accept="image/*" capture="environment" hidden onChange={(e) => onPhoto(e.target.files?.[0])} /></label>
            <label><IconCamera style={{ color: 'var(--text-muted)' }} />Из галереи<input type="file" accept="image/*" hidden onChange={(e) => onPhoto(e.target.files?.[0])} /></label>
          </div>
          <label className="field"><span>Сумма вручную</span>
            <input className="input big" inputMode="decimal" placeholder="0" value={amountStr} onChange={(e) => setAmountStr(e.target.value)} />
          </label>
        </main>
        <div className="bottom-actions">
          <button className="btn" disabled={!amount} onClick={() => { setMain('expense'); setPhase('idle'); }}>Продолжить</button>
        </div>
        {toast}
      </div>
    );
  }

  return (
    <div className="screen">
      <CloseBar title={editing ? 'Операция' : 'Новая операция'} />
      <main className="content">
        {isAsset ? <p className="muted" style={{ margin: 0 }}>{editing!.type === 'asset_buy' ? 'Покупка актива' : 'Продажа актива'} — оценку актива меняйте в разделе «Активы».</p> : <Segmented<Main> label="Тип операции" value={main} onChange={switchMain}
          options={[{ value: 'expense', label: 'Расход' }, { value: 'income', label: 'Доход' }, { value: 'transfer', label: 'Перевод' }, { value: 'debt', label: 'Долг' }]} />}

        {!editing && (
          <>
            <div className="capture">
              <label className="photo">
                <IconCamera />Фото чека
                <input type="file" accept="image/*" hidden onChange={(e) => onPhoto(e.target.files?.[0])} />
              </label>
              <button type="button" className={`mic ${listening ? 'listening' : ''}`} onClick={voice}><IconMic />{listening ? 'Слушаю…' : 'Голосом'}</button>
            </div>
            <label className="field">
              <span>Или напишите как есть</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <input ref={textRef} className="input" placeholder="зерно для кофейни 22400" value={text} enterKeyHint="go"
                  onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && recognizeText()} />
                {text.trim() && <button className="btn small" style={{ width: 'auto' }} disabled={busy} onClick={recognizeText}>{busy ? '…' : canAi ? 'Разобрать' : 'В очередь'}</button>}
              </div>
            </label>
          </>
        )}

        {main === 'debt' && (
          <div className="chips">
            {DEBT_MODES.map((m) => <button key={m.value} className="chip" aria-pressed={debtMode === m.value} onClick={() => { setDebtMode(m.value); setDebtId(undefined); }} disabled={!!editing}>{m.label}</button>)}
          </div>
        )}

        <section className="card" style={{ gap: 0 }}>
          {aiFilled && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--positive)', fontWeight: 700, fontSize: 13, paddingBottom: 8, borderBottom: '1px solid var(--line)' }}>
              <IconSpark size={18} />Финансист распознал — проверьте
            </div>
          )}
          <label className="kv">
            <span className="k">Сумма</span>
            <span className="v">
              <input className="num" inputMode="decimal" placeholder="0" value={amountStr} aria-label="Сумма"
                onChange={(e) => { setAmountStr(e.target.value); setToAmountStr(''); setTouched(true); }}
                style={{ background: 'none', border: 0, outline: 'none', textAlign: 'right', fontWeight: 700, fontSize: 17, width: 150 }} />
              {currency === 'USD' ? '$' : 'сом'}
            </span>
          </label>

          {!isAsset && (main === 'expense' || main === 'income') && (
            <>
              <KV k={isPayout ? 'Откуда' : 'Чьё'} v={scope === 'business' ? `${isPayout ? 'Выплата' : 'Бизнес'} · ${biz?.name ?? '?'}` : 'Личное'} onClick={() => setPicker('scope')} />
              <KV k="Категория" v={cat?.name ?? 'Выбрать'} onClick={() => setPicker('category')} />
              {main === 'income' && scope === 'personal' && <KV k="Тип дохода" v={INCOME_KIND[incomeKind]} onClick={() => setPicker('kind')} />}
            </>
          )}

          {main === 'debt' && (needsNewDebt ? (
            <>
              <label className="kv"><span className="k">{debtMode === 'debt_take' ? 'Кто дал' : 'Кому дал'}</span>
                <input value={counterparty} onChange={(e) => setCounterparty(e.target.value)} placeholder="Имя"
                  style={{ background: 'none', border: 0, outline: 'none', textAlign: 'right', fontWeight: 700, fontSize: 15, width: 170 }} /></label>
              <label className="kv"><span className="k">Вернуть до</span>
                <input type="date" value={dueDate} min={date} onChange={(e) => setDueDate(e.target.value)}
                  style={{ background: 'none', border: 0, outline: 'none', textAlign: 'right', fontWeight: 700, fontSize: 15, colorScheme: 'dark' }} /></label>
              {debtMode === 'debt_give' && <KV k="Чьи деньги" v={debtForLabel} onClick={() => setPicker('debtFor')} />}
            </>
          ) : (
            <KV k="Долг" v={debt ? debt.counterparty : openDebts.length ? 'Выбрать' : 'Нет открытых'} onClick={() => setPicker('debt')} />
          ))}
          {pickedDebt && wallet && (
            <KV k="Осталось по долгу" v={<><Money v={pickedLeft} cur={pickedDebt.currency} />{pickedLeft > 0 && <span className="link" style={{ fontSize: 13, marginLeft: 8 }}>весь</span>}</>}
              onClick={pickedLeft > 0 ? () => { setAmountStr(fmtNum(convert(pickedLeft, pickedDebt.currency, wallet.currency, d.settings.rate))); setTouched(true); } : undefined} />
          )}

          <KV k="Дата" v={date === isoDate() ? 'Сегодня' : date === addDays(isoDate(), -1) ? 'Вчера' : fmtDate(date)} onClick={() => setPicker('date')} />
          <KV k={main === 'transfer' ? 'Откуда' : 'Счёт'} v={walletLabel(wallet)} onClick={() => setPicker('wallet')} />
          {main === 'transfer' && <KV k="Куда" v={walletLabel(toWallet)} onClick={() => setPicker('to')} />}
          {main === 'transfer' && toWallet && (
            <button type="button" className="link" style={{ alignSelf: 'flex-end', fontSize: 14, minHeight: 44 }}
              onClick={() => { setWalletId(toWalletId); setToWalletId(walletId); setToAmountStr(''); setTouched(true); }}>⇅ Поменять местами</button>
          )}
          {main === 'transfer' && wallet && toWallet && wallet.currency !== toWallet.currency && (
            <label className="kv"><span className="k">Зачислено</span>
              <span className="v"><input className="num" inputMode="decimal" value={toAmountStr} aria-label="Сумма зачисления"
                placeholder={amount ? String(Math.round(convert(amount, wallet.currency, toWallet.currency, d.settings.rate)) / 100) : '0'}
                onChange={(e) => setToAmountStr(e.target.value)} style={{ background: 'none', border: 0, outline: 'none', textAlign: 'right', fontWeight: 700, fontSize: 17, width: 120 }} />
                {toWallet.currency === 'USD' ? '$' : 'сом'}</span></label>
          )}
          <label className="kv"><span className="k">Заметка</span>
            <input value={note} onChange={(e) => { setNote(e.target.value); setTouched(true); }} placeholder="необязательно"
              style={{ background: 'none', border: 0, outline: 'none', textAlign: 'right', fontWeight: 600, fontSize: 15, width: 190 }} /></label>
        </section>

        {main === 'debt' && debtMode === 'debt_take' && (
          <DebtPurpose title="На что берёте деньги" value={debtForPick} onChange={touch(setDebtFor)} businesses={d.businesses} detail={debtPurpose} onDetail={(v) => { setDebtPurpose(v); setTouched(true); }} />
        )}

        {main === 'transfer' && wallet && toWallet && toWallet.id !== wallet.id && !!amount && (
          <section className="card" style={{ gap: 0, paddingTop: 4, paddingBottom: 4 }} aria-label="Остатки после перевода">
            <KV k={wallet.name} v={<span><Money v={balBefore.get(wallet.id!) ?? 0} bare /> → <Money v={(balBefore.get(wallet.id!) ?? 0) - amount} cur={wallet.currency} /></span>} />
            <KV k={toWallet.name} v={<span><Money v={balBefore.get(toWallet.id!) ?? 0} bare /> → <Money v={(balBefore.get(toWallet.id!) ?? 0) + received} cur={toWallet.currency} /></span>} />
          </section>
        )}
        {shortBy > 0 && wallet && <p className="caption" style={{ color: 'var(--accent)' }}>На счёте «{wallet.name}» не хватает <Money v={shortBy} cur={wallet.currency} />: остаток уйдёт в минус. Проверьте сумму и счёт.</p>}
        {overpay > 0 && pickedDebt && <p className="caption" style={{ color: 'var(--accent)' }}>Это больше остатка долга на <Money v={overpay} cur={pickedDebt.currency} />. Долг закроется, лишнее в долг не запишется.</p>}
        {main === 'expense' && categoryId === sadaqa?.id && <p className="caption">Садака учитывается в плане месяца.</p>}
        {main === 'transfer' && <p className="caption">Перевод между своими счетами — не доход и не расход. Перевод с личного счёта на счёт бизнеса — взнос, обратно — изъятие.</p>}
        {main === 'debt' && <p className="caption">{needsNewDebt
          ? `Сумма — сколько ${debtMode === 'debt_take' ? 'вам дали' : 'вы дали'}. Счёт — куда ${debtMode === 'debt_take' ? 'пришли' : 'откуда ушли'} деньги. Только беспроцентные долги (кард хасан).`
          : 'Только беспроцентные долги (кард хасан).'}</p>}
        {editing && <button className="btn danger small" onClick={remove}>Удалить операцию</button>}
      </main>

      <div className="bottom-actions">
        {!busy && <Missing text={missing} />}
        <button className="btn" disabled={!valid || busy} onClick={save}>{editing ? 'Сохранить изменения' : 'Сохранить'}</button>
        {!editing && <p className="caption" style={{ textAlign: 'center', margin: 0 }}>Без сети — сохранится в очередь и распознается позже</p>}
      </div>

      <Picker open={picker === 'category'} onClose={() => setPicker(null)} title="Категория" value={categoryId}
        options={cats.map((c) => ({ value: c.id!, label: c.name }))} onPick={touch(setCategoryId)} />
      <Picker open={picker === 'scope'} onClose={() => setPicker(null)} title="Чьё" value={scope === 'business' ? `b${businessId}` : 'personal'}
        options={main === 'income' ? incomeScopeOptions : scopeOptions} onPick={touch((v: string) => {
          const sc: Scope = v === 'personal' ? 'personal' : 'business';
          const b = sc === 'business' ? Number(v.slice(1)) : undefined;
          const pay = passiveBiz(b);
          setScope(sc); setBusinessId(b);
          setCategoryId(pay ? payoutCategory(b) : defaultCategory(main === 'income' ? 'income' : 'expense', sc));
          if (pay) setIncomeKind('passive');
          const w = defaultWallet(sc, b, wallet?.currency);
          if (w && (sc === 'business' && !pay ? w.businessId === b : w.scope === 'personal')) setWalletId(w.id);
        })} />
      <Picker open={picker === 'kind'} onClose={() => setPicker(null)} title="Тип дохода" value={incomeKind}
        options={(Object.keys(INCOME_KIND) as IncomeKind[]).map((k) => ({ value: k, label: INCOME_KIND[k], sub: KIND_HINT[k] }))} onPick={touch(setIncomeKind)} />
      <Picker open={picker === 'wallet'} onClose={() => setPicker(null)} title="Счёт" value={walletId}
        footer={<button className="btn ghost small" onClick={() => nav('/wallets/new')}>+ Новый счёт</button>}
        options={activeWallets.map((w) => ({ value: w.id!, label: walletLabel(w), sub: walletSub(w) }))} onPick={touch((v: number) => { setWalletId(v); setToAmountStr(''); if (main === 'transfer' && v === toWalletId) setToWalletId(onlyOther(v)); })} />
      <Picker open={picker === 'to'} onClose={() => setPicker(null)} title="Куда" value={toWalletId}
        footer={<button className="btn ghost small" onClick={() => nav('/wallets/new')}>+ Новый счёт</button>}
        options={activeWallets.filter((w) => w.id !== walletId).map((w) => ({ value: w.id!, label: walletLabel(w), sub: walletSub(w) }))} onPick={touch((v: number) => { setToWalletId(v); setToAmountStr(''); })} />
      <Picker open={picker === 'debtFor'} onClose={() => setPicker(null)} title="Чьи деньги дали" value={debtForValue}
        options={scopeOptions.map((o) => ({ ...o, sub: o.value === 'personal' ? 'семья, дом, личные траты' : 'долг бизнеса — виден в его деталях' }))} onPick={touch(setDebtFor)} />
      <Picker open={picker === 'debt'} onClose={() => setPicker(null)} title="Долг" value={debtId}
        options={openDebts.map((x) => ({ value: x.id!, label: x.counterparty, sub: <>осталось <Money v={debtRemaining(x, d.txs, d.settings.rate)} cur={x.currency} />{x.purpose ? ` · ${x.purpose}` : ''}{x.dueDate ? ` · до ${fmtDate(x.dueDate)}` : ''}</> }))} onPick={touch(setDebtId)} />
      <DatePickerSheet open={picker === 'date'} value={date} onClose={() => setPicker(null)} onPick={touch(setDate)} />
      {toast}
    </div>
  );
}

const KIND_HINT: Record<IncomeKind, string> = {
  active: 'зарплата, оплата за работу',
  business: 'прибыль бизнеса, полученная лично',
  passive: 'аренда, доля без участия',
  portfolio: 'дивиденды, сукук, рост активов',
};

function DatePickerSheet({ open, value, onClose, onPick }: { open: boolean; value: string; onClose: () => void; onPick: (v: string) => void }) {
  const today = isoDate();
  const [custom, setCustom] = useState(value);
  useEffect(() => setCustom(value), [value, open]);
  if (!open) return null;
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label="Дата" onClick={(e) => e.stopPropagation()}>
        <div className="grip" />
        <h2>Дата</h2>
        {[[today, 'Сегодня'], [addDays(today, -1), 'Вчера'], [addDays(today, -2), 'Позавчера']].map(([v, l]) => (
          <button key={v} className="opt" aria-selected={value === v} onClick={() => { onPick(v); onClose(); }}>{l}<span className="caption">{fmtDate(v)}</span></button>
        ))}
        <label className="field"><span>Другая дата</span>
          <input type="date" className="input" value={custom} max={today} style={{ colorScheme: 'dark' }} onChange={(e) => setCustom(e.target.value)} />
        </label>
        <button className="btn" disabled={!custom} onClick={() => { onPick(custom); onClose(); }}>Выбрать</button>
      </div>
    </div>
  );
}
