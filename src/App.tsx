import { useEffect, useRef } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation, type Location } from 'react-router-dom';
import { PrivacyProvider } from './ui/privacy';
import Home from './screens/Home';
import Operations from './screens/Operations';
import Add from './screens/Add';
import BusinessList, { BusinessDetail, BusinessForm } from './screens/Business';
import Advisor from './screens/Advisor';
import Review, { ReviewLatest } from './screens/Review';
import GoalScreen from './screens/Goal';
import Debts, { DebtDetail, DebtForm } from './screens/Debts';
import Wallets, { WalletForm } from './screens/Wallets';
import Assets, { AssetForm } from './screens/Assets';
import ZakatScreen from './screens/Zakat';
import Settings, { SadaqaScreen } from './screens/Settings';
import CapitalScreen from './screens/Capital';
import SyncScreen from './screens/Sync';
import { ListIndex, ListLayout, OperationModal } from './ui/Desktop';
import { Sidebar, useWide, WIDE } from './ui/Sidebar';
import { ErrorBar } from './ui/ErrorBar';
import { processQueue } from './lib/queue';

function ScrollTop() {
  useEffect(() => {
    // окно операции открывается поверх — страницу под ним не прокручивать
    const onHash = (e: HashChangeEvent) => {
      const over = (u: string) => window.matchMedia(WIDE).matches && isOperation(new URL(u).hash.slice(1).split('?')[0]);
      if (!over(e.oldURL) && !over(e.newURL)) window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return null;
}

const isOperation = (path: string) => path === '/add' || path.startsWith('/tx/');

/** На компьютере операция открывается окном: под ним остаётся страница, с которой её открыли */
function Screens() {
  const wide = useWide();
  const location = useLocation();
  const modal = wide && isOperation(location.pathname);
  const under = useRef<Pick<Location, 'pathname' | 'search'>>({ pathname: '/operations', search: '' });
  if (!isOperation(location.pathname)) under.current = location;
  return (
    <>
      <div inert={modal}>
        <Routes location={modal ? under.current : location}>
          <Route path="/" element={<Home />} />
          <Route path="/capital" element={<CapitalScreen />} />
          <Route path="/operations" element={<Operations />} />
          <Route path="/add" element={<Add />} />
          <Route path="/tx/:id" element={<Add />} />
          <Route path="/business" element={<BusinessList />} />
          <Route path="/business/new" element={<BusinessForm />} />
          <Route path="/business/:id" element={<BusinessDetail />} />
          <Route path="/business/:id/edit" element={<BusinessForm />} />
          <Route path="/advisor" element={<Advisor />} />
          <Route path="/review" element={<ReviewLatest />} />
          <Route path="/review/:month" element={<Review />} />
          <Route path="/goal" element={<GoalScreen />} />
          <Route path="/debts" element={<ListLayout list={<Debts />} />}>
            <Route index element={<ListIndex list={<Debts />} hint="Выберите долг слева, чтобы увидеть подробности и историю." />} />
            <Route path="new" element={<DebtForm />} />
            <Route path=":id" element={<DebtDetail />} />
            <Route path=":id/edit" element={<DebtForm />} />
          </Route>
          <Route path="/wallets" element={<ListLayout list={<Wallets />} />}>
            <Route index element={<ListIndex list={<Wallets />} hint="Выберите счёт слева, чтобы увидеть остаток, операции и настройки." />} />
            <Route path="new" element={<WalletForm />} />
            <Route path=":id" element={<WalletForm />} />
          </Route>
          <Route path="/assets" element={<Assets />} />
          <Route path="/assets/new" element={<AssetForm />} />
          <Route path="/assets/:id" element={<AssetForm />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/sync" element={<SyncScreen />} />
          <Route path="/zakat" element={<ZakatScreen />} />
          <Route path="/sadaqa" element={<SadaqaScreen />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
      {modal && (
        <OperationModal key={location.key}>
          <Routes>
            <Route path="/add" element={<Add />} />
            <Route path="/tx/:id" element={<Add />} />
          </Routes>
        </OperationModal>
      )}
    </>
  );
}

export default function App() {
  useEffect(() => {
    processQueue();
    const on = () => processQueue();
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  }, []);
  return (
    <PrivacyProvider>
      <HashRouter>
        <Sidebar />
        <ErrorBar />
        <ScrollTop />
        <Screens />
      </HashRouter>
    </PrivacyProvider>
  );
}
