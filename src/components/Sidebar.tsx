import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  BookOpenCheck,
  Inbox,
  LibraryBig,
  MessageSquareText,
  RefreshCw,
  Settings2,
  Sprout,
  Waypoints,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import {
  selectDueNodes,
  selectPendingDrafts,
  selectPendingStable,
  selectUnreadNotifications,
  useAppStore,
} from '../store';

export function Sidebar() {
  const navigate = useNavigate();
  const location = useLocation();
  const kb = useAppStore((s) => s.kb);
  const settings = useAppStore((s) => s.settings);

  const dueCount = selectDueNodes(kb).length;
  const pendingDrafts = selectPendingDrafts(kb).length;
  const pendingStable = selectPendingStable(kb).length;
  const unread = selectUnreadNotifications(kb);

  const isAskActive = location.pathname === '/' || location.pathname.startsWith('/explain');

  const itemClass = ({ isActive }: { isActive: boolean }) => `nav-item ${isActive ? 'active' : ''}`;

  return (
    <aside className="sidebar">
      <button type="button" className="brand" onClick={() => navigate('/')} aria-label="回到学习问答">
        <span className="brand-mark">
          <BrandMark size={26} />
        </span>
        <span className="brand-text">
          <span className="brand-name">图式生长</span>
          <span className="brand-sub">EquilibraGrow</span>
        </span>
      </button>

      <div className="sidebar-scroll">
        <div className="nav-section">
          <div className="nav-section-label">学习</div>
          <NavLink to="/" className={() => `nav-item ${isAskActive ? 'active' : ''}`}>
            <MessageSquareText size={17} strokeWidth={1.8} />
            <span className="nav-label">学习问答</span>
          </NavLink>
          <NavLink to="/library" className={itemClass}>
            <LibraryBig size={17} strokeWidth={1.8} />
            <span className="nav-label">知识库</span>
          </NavLink>
          <NavLink to="/graph" className={itemClass}>
            <Waypoints size={17} strokeWidth={1.8} />
            <span className="nav-label">知识地图</span>
          </NavLink>
        </div>

        <div className="nav-section">
          <div className="nav-section-label">巩固</div>
          <NavLink to="/review" className={itemClass}>
            <RefreshCw size={17} strokeWidth={1.8} />
            <span className="nav-label">复习</span>
            {dueCount > 0 && <span className="nav-count is-due">{dueCount}</span>}
          </NavLink>
          <NavLink to="/pending" className={itemClass}>
            <Sprout size={17} strokeWidth={1.8} />
            <span className="nav-label">待巩固</span>
            {pendingStable > 0 && <span className="nav-count">{pendingStable}</span>}
          </NavLink>
          <NavLink to="/drafts" className={itemClass}>
            <Inbox size={17} strokeWidth={1.8} />
            <span className="nav-label">待整理</span>
            {pendingDrafts > 0 && <span className="nav-count is-alert">{pendingDrafts}</span>}
          </NavLink>
        </div>

        <div className="nav-section">
          <div className="nav-section-label">系统</div>
          <NavLink to="/notifications" className={itemClass}>
            <Bell size={17} strokeWidth={1.8} />
            <span className="nav-label">通知</span>
            {unread > 0 && <span className="nav-count">{unread > 9 ? '9+' : unread}</span>}
          </NavLink>
          <NavLink to="/settings" className={itemClass}>
            <Settings2 size={17} strokeWidth={1.8} />
            <span className="nav-label">设置</span>
          </NavLink>
        </div>
      </div>

      <div className="sidebar-foot">
        <div className="ai-pill" title={settings.mode === 'mock' ? '当前使用离线演示模式' : '已连接 OpenAI 兼容接口'}>
          <span className={`ai-pill-dot ${settings.mode === 'openai' ? 'is-live' : ''}`} />
          <span className="ai-pill-text">
            <div className="ai-pill-title">{settings.mode === 'openai' ? 'AI 已接入' : '演示模式'}</div>
            <div className="ai-pill-sub">
              {settings.mode === 'openai'
                ? settings.model || 'OpenAI 兼容接口'
                : '内置示例 · 离线可用'}
            </div>
          </span>
        </div>
        <div className="sidebar-quote">从已知，走向未知。</div>
      </div>
    </aside>
  );
}
