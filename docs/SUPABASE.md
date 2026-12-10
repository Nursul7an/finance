# Облако: настройка Supabase (один раз)

1. **Проект.** supabase.com → New project. Регион — ближайший (например, Frankfurt). Пароль базы сохраните у себя — приложению он не нужен.
2. **Таблицы.** SQL Editor → New query → вставить весь файл `supabase/schema.sql` → Run. Должно быть «Success. No rows returned».
3. **Письмо с кодом.** Authentication → Emails → Templates → **Magic Link**. Замените текст письма на:
   ```html
   <h2>Код входа в Finance</h2>
   <p>Ваш код: <strong>{{ .Token }}</strong></p>
   <p>Если вы не входили — просто удалите это письмо.</p>
   ```
   Без `{{ .Token }}` придёт ссылка вместо кода, а ссылка на iPhone открывается в Safari, не в приложении.
4. **Вход по email** включён по умолчанию (Authentication → Sign In / Providers → Email). Регистрацию новых пользователей после своего первого входа можно выключить там же («Allow new users to sign up» → off): тогда никто другой не создаст аккаунт.
5. **Ключи для приложения.** Project Settings → API: `Project URL` и `anon` / `publishable` key. Их добавляют в Vercel → проект finance → Settings → Environment Variables (Production) или в файл `.env.production` в репозитории:
   ```
   VITE_SUPABASE_URL=https://xxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJ... или sb_publishable_...
   ```
   Это публичные значения: доступ к данным закрыт входом и правилами RLS (каждый видит только свои строки). **`service_role` / secret key никуда не вставлять.**

## Как это устроено
- Рабочая база — на телефоне (IndexedDB). Приложение работает без сети.
- Каждое изменение через ~3 с уходит в таблицу `records` (запись целиком в `data`, jsonb). При открытии приложения забираются изменения с других устройств.
- Данные читаемые: Table Editor → `records`, а удобнее — представления `v_transactions`, `v_wallets`, `v_assets`, `v_debts`, `v_businesses` (суммы уже в сомах/долларах). Они же — основа для будущих отчётов, Telegram-бота и выгрузки в Google Sheets.
- Ключ Claude API в облако не копируется — он остаётся на каждом телефоне.
- Вход — по коду из письма. Пароль от аккаунта не нужен.
- Удаление данных на телефоне в Настройках сначала отключает облако на этом телефоне, поэтому копия в облаке остаётся.
