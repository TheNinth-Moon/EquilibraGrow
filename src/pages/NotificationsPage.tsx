import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowUpRight,
  Bell,
  Check,
  CheckCheck,
  FileText,
  Info,
  RefreshCw,
  Sprout,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { selectUnreadNotifications, useAppStore } from '../store';
import type { AppNotification, NotificationType } from '../types';
import { EmptyState, PageHeader } from '../components/ui';
import { addDays, dayKey, formatDate, formatRelative } from '../lib/date';
import '../styles/review.css';

type FilterKey = 'all' | 'unread' | NotificationType;

const TYPE_META: Record<NotificationType, { label: string; icon: LucideIcon; tone: string }> = {
  review: { label: '复习', icon: RefreshCw, tone: 'is-review' },
  pending: { label: '待巩固', icon: Sprout, tone: 'is-pending' },
  correction: { label: '纠错', icon: AlertCircle, tone: 'is-correction' },
  draft: { label: '整理', icon: FileText, tone: 'is-draft' },
  system: { label: '系统', icon: Info, tone: 'is-system' },
};

const TYPE_ORDER: NotificationType[] = ['review', 'pending', 'correction', 'draft', 'system'];

function linkLabel(link: string): string {
  if (link === '/review') return '去复习';
  if (link === '/pending') return '去待巩固';
  if (link === '/drafts') return '去待整理';
  if (link === '/library') return '去知识库';
  if (link === '/') return '去提问';
  if (link.startsWith('/knowledge/')) return '查看知识详情';
  return '前往查看';
}

export function NotificationsPage() {
  const navigate = useNavigate();
  const kb = useAppStore((s) => s.kb);
  const markNotificationRead = useAppStore((s) => s.markNotificationRead);
  const markAllNotificationsRead = useAppStore((s) => s.markAllNotificationsRead);
  const toast = useAppStore((s) => s.toast);

  const [filter, setFilter] = useState<FilterKey>('all');

  const unread = useMemo(() => selectUnreadNotifications(kb), [kb]);
  const sorted = useMemo(
    () => [...kb.notifications].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [kb.notifications],
  );

  const filters = useMemo(() => {
    const base: { key: FilterKey; label: string; count: number }[] = [
      { key: 'all', label: '全部', count: sorted.length },
      { key: 'unread', label: '未读', count: unread },
    ];
    for (const type of TYPE_ORDER) {
      const count = sorted.filter((n) => n.type === type).length;
      if (count > 0) base.push({ key: type, label: TYPE_META[type].label, count });
    }
    return base;
  }, [sorted, unread]);

  const filtered = useMemo(() => {
    if (filter === 'all') return sorted;
    if (filter === 'unread') return sorted.filter((n) => !n.read);
    return sorted.filter((n) => n.type === filter);
  }, [sorted, filter]);

  const groups = useMemo(() => {
    const map = new Map<string, AppNotification[]>();
    for (const notice of filtered) {
      const key = dayKey(notice.createdAt);
      const list = map.get(key);
      if (list) list.push(notice);
      else map.set(key, [notice]);
    }
    return Array.from(map.entries());
  }, [filtered]);

  const todayKey = dayKey(new Date());
  const yesterdayKey = dayKey(addDays(new Date(), -1));
  const groupLabel = (key: string) => {
    if (key === todayKey) return '今天';
    if (key === yesterdayKey) return '昨天';
    return formatDate(key);
  };

  const handleOpen = (notice: AppNotification) => {
    if (!notice.read) markNotificationRead(notice.id);
    if (notice.link) navigate(notice.link);
  };

  const handleMarkAll = () => {
    if (unread === 0) return;
    markAllNotificationsRead();
    toast('已全部标为已读。', 'info');
  };

  const emptyTitle =
    filter === 'all'
      ? '暂时没有通知'
      : filter === 'unread'
        ? '没有未读通知'
        : `没有「${TYPE_META[filter].label}」类通知`;
  const emptyDesc =
    filter === 'all'
      ? '复习到期、待巩固确认、纠错反馈与系统消息都会出现在这里。先去学点什么，或完成一次复习吧。'
      : filter === 'unread'
        ? '所有通知都已读过，可以安心继续学习。'
        : `等有新的${TYPE_META[filter].label}通知时，它会出现在这里。`;

  return (
    <div className="page notif-page">
      <PageHeader
        eyebrow="NOTICES"
        title="通知"
        subtitle="复习到期、待巩固确认、纠错反馈与系统消息都会汇集在这里。点开一条通知，就能回到对应的学习现场。"
        actions={
          <div className="notif-head-actions">
            {unread > 0 ? (
              <span className="notif-unread-pill">
                <span className="notif-unread-pulse" aria-hidden="true" />
                {unread} 条未读
              </span>
            ) : (
              <span className="notif-all-clear">
                <Check size={14} />
                全部已读
              </span>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleMarkAll}
              disabled={unread === 0}
            >
              <CheckCheck size={15} />
              全部标为已读
            </button>
          </div>
        }
      />

      <div className="notif-toolbar">
        <div className="tabs notif-tabs" role="tablist" aria-label="通知筛选">
          {filters.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={filter === item.key}
              className={`tab ${filter === item.key ? 'is-active' : ''}`}
              onClick={() => setFilter(item.key)}
            >
              {item.label}
              <span className="tab-count">{item.count}</span>
            </button>
          ))}
        </div>
        <span className="notif-toolbar-note">
          <Bell size={13} />
          共 {sorted.length} 条 · {unread} 条未读
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="card notif-empty-card">
          <EmptyState
            icon={filter === 'unread' ? <CheckCheck size={24} /> : <Bell size={24} />}
            title={emptyTitle}
            description={emptyDesc}
            action={
              filter !== 'all' ? (
                <button type="button" className="btn btn-secondary" onClick={() => setFilter('all')}>
                  查看全部通知
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="notif-groups">
          {groups.map(([key, items]) => (
            <section className="notif-group" key={key}>
              <div className="notif-group-head">
                <span className="notif-group-label">{groupLabel(key)}</span>
                <span className="notif-group-count">{items.length} 条</span>
              </div>
              <ul className="notif-list">
                {items.map((notice) => {
                  const meta = TYPE_META[notice.type] ?? TYPE_META.system;
                  const Icon = meta.icon;
                  return (
                    <li className={`notif-item ${notice.read ? 'is-read' : 'is-unread'}`} key={notice.id}>
                      <div className={`notif-icon ${meta.tone}`}>
                        <Icon size={18} />
                        {!notice.read && <span className="notif-dot" aria-hidden="true" />}
                      </div>
                      <div className="notif-content">
                        <div
                          className="notif-open"
                          role="button"
                          tabIndex={0}
                          aria-label={`${meta.label}通知：${notice.title}${notice.read ? '' : '（未读）'}`}
                          onClick={() => handleOpen(notice)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              handleOpen(notice);
                            }
                          }}
                        >
                          <div className="notif-meta">
                            <span className="notif-type">{meta.label}</span>
                            <span className="notif-meta-sep">·</span>
                            <span className="notif-time" title={formatDate(notice.createdAt)}>
                              {formatRelative(notice.createdAt)}
                            </span>
                            {!notice.read && <span className="notif-unread-label">未读</span>}
                          </div>
                          <div className="notif-title">{notice.title}</div>
                          {notice.body && <p className="notif-body">{notice.body}</p>}
                          {notice.link && (
                            <span className="notif-link">
                              {linkLabel(notice.link)}
                              <ArrowUpRight size={13} />
                            </span>
                          )}
                        </div>
                        {!notice.read && (
                          <button
                            type="button"
                            className="notif-mark"
                            onClick={() => markNotificationRead(notice.id)}
                          >
                            <Check size={13} />
                            标为已读
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
