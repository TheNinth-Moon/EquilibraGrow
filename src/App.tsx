import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Sidebar } from './components/Sidebar';
import { BrandMark } from './components/BrandMark';
import { Toaster } from './components/ui';
import { DraftReviewModal } from './components/DraftReviewModal';
import { useAppStore } from './store';
import { AskPage } from './pages/AskPage';
import { ExplainPage } from './pages/ExplainPage';
import { LibraryPage } from './pages/LibraryPage';
import { KnowledgePage } from './pages/KnowledgePage';
import { GraphPage } from './pages/GraphPage';
import { ReviewPage } from './pages/ReviewPage';
import { PendingPage } from './pages/PendingPage';
import { DraftsPage } from './pages/DraftsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { SettingsPage } from './pages/SettingsPage';
import { LoginPage } from './pages/LoginPage';
import { useAuthStore } from './auth';

function ScrollReset() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.querySelector('.main-area')?.scrollTo({ top: 0 });
  }, [pathname]);
  return null;
}

function Splash() {
  return (
    <div className="splash">
      <div className="splash-mark">
        <BrandMark size={38} />
      </div>
      <div className="splash-name">图式生长</div>
      <div className="splash-text">正在整理你的知识脉络…</div>
    </div>
  );
}

export default function App() {
  const hydrated = useAppStore((s) => s.hydrated);
  const hydrate = useAppStore((s) => s.hydrate);
  const authLoaded = useAuthStore((s) => s.loaded);
  const account = useAuthStore((s) => s.account);
  const hydrateAuth = useAuthStore((s) => s.hydrate);
  const settingsUserName = useAppStore((s) => s.settings.userName);
  const profileName = useAppStore((s) => s.kb.profile.name);
  const updateSettings = useAppStore((s) => s.updateSettings);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    void hydrateAuth();
  }, [hydrateAuth]);

  // 问候与个人知识库统一使用本地账号的用户名，保持两处显示一致。
  useEffect(() => {
    if (!account || !hydrated) return;
    if (settingsUserName === account.username && profileName === account.username) return;
    void updateSettings({ userName: account.username });
  }, [account, hydrated, settingsUserName, profileName, updateSettings]);

  if (!authLoaded) return <Splash />;
  if (!account) return <LoginPage />;
  if (!hydrated) return <Splash />;

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="main-area">
        <ScrollReset />
        <Routes>
          <Route path="/" element={<AskPage />} />
          <Route path="/explain" element={<ExplainPage />} />
          <Route path="/library" element={<LibraryPage />} />
          <Route path="/knowledge/:id" element={<KnowledgePage />} />
          <Route path="/graph" element={<GraphPage />} />
          <Route path="/review" element={<ReviewPage />} />
          <Route path="/pending" element={<PendingPage />} />
          <Route path="/drafts" element={<DraftsPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <DraftReviewModal />
      <Toaster />
    </div>
  );
}
