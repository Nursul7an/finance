import { useEffect } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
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
import { Sidebar } from './ui/Sidebar';
import { ErrorBar } from './ui/ErrorBar';
import { processQueue } from './lib/queue';

function ScrollTop() {
  useEffect(() => {
    const onHash = () => window.scrollTo(0, 0);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return null;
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
        <Routes>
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
          <Route path="/debts" element={<Debts />} />
          <Route path="/debts/new" element={<DebtForm />} />
          <Route path="/debts/:id" element={<DebtDetail />} />
          <Route path="/debts/:id/edit" element={<DebtForm />} />
          <Route path="/wallets" element={<Wallets />} />
          <Route path="/wallets/new" element={<WalletForm />} />
          <Route path="/wallets/:id" element={<WalletForm />} />
          <Route path="/assets" element={<Assets />} />
          <Route path="/assets/new" element={<AssetForm />} />
          <Route path="/assets/:id" element={<AssetForm />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/sync" element={<SyncScreen />} />
          <Route path="/zakat" element={<ZakatScreen />} />
          <Route path="/sadaqa" element={<SadaqaScreen />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </HashRouter>
    </PrivacyProvider>
  );
}
