import { useEffect, useId, useRef, useState } from 'react';
import { Button } from 'primereact/button';
import { Badge } from 'primereact/badge';
import { OverlayPanel } from 'primereact/overlaypanel';
import { ProgressSpinner } from 'primereact/progressspinner';
import { Message } from 'primereact/message';
import { useUI } from './UIProvider';
import presentation from '../../../../../shared/ui/notification-ui.json';

const { labels, classes, kindIcons, levelClasses } = presentation;
interface NotificationItem { id: string; title: string; content: string | null; type: string | null; data: Record<string, unknown> | null; is_read: boolean; created_at: string; source?: 'dentai' | 'tele'; link?: string; target?: string; kind?: keyof typeof kindIcons | null; level?: keyof typeof levelClasses | null }
interface NotificationBellProps {
  notifications: NotificationItem[]; unreadCount?: number; syncPending?: boolean; loading?: boolean; error?: boolean; onRefresh?: () => void;
  onMarkRead: (id: string) => Promise<unknown>; onMarkAllRead: () => Promise<unknown>; onItemClick: (item: NotificationItem) => void;
}

function Icon({ name, size = 18, className = '' }: { name: string; size?: number; className?: string }) {
  return <span aria-hidden="true" className={`dentai-material-symbol ${className}`} style={{ fontSize: size }}>{name}</span>;
}

export function NotificationBell(props: NotificationBellProps) {
  const { identity } = useUI();
  return <NotificationInbox key={identity} {...props} />;
}

function NotificationInbox({ notifications, unreadCount, syncPending, loading = false, error, onRefresh, onMarkRead, onMarkAllRead, onItemClick }: NotificationBellProps) {
  const panel = useRef<OverlayPanel>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const { identity, notify } = useUI();
  const owner = useRef(identity); owner.current = identity;
  const alive = useRef(false);
  const pending = useRef(false);
  const [marking, setMarking] = useState(false);
  const unread = unreadCount ?? notifications.filter(item => !item.is_read).length;
  async function mark(item?: NotificationItem) {
    if (pending.current) return;
    const originalOwner = identity;
    pending.current = true; setMarking(true);
    try {
      if (!item) await onMarkAllRead();
      else if (!item.is_read) await onMarkRead(item.id);
      if (!alive.current || owner.current !== originalOwner) return;
      if (item) { onItemClick(item); panel.current?.hide(); }
      onRefresh?.();
    } catch {
      if (alive.current && owner.current === originalOwner) notify({ severity: 'error', summary: 'Chưa đánh dấu được thông báo. Vui lòng thử lại.' });
    } finally {
      pending.current = false;
      if (alive.current && owner.current === originalOwner) setMarking(false);
    }
  }
  useEffect(() => {
    alive.current = true;
    const close = () => panel.current?.hide();
    window.addEventListener('resize', close);
    return () => { alive.current = false; window.removeEventListener('resize', close); };
  }, []);
  return <>
    <span className={classes.bell}>
    <Button type="button" icon={options => <Icon name="notifications" size={22} className={options.iconProps.className} />} rounded text severity="secondary"
      aria-label={unread ? `Thông báo, ${unread} chưa đọc` : labels.title} aria-haspopup="dialog" aria-expanded={open}
      aria-controls={open ? id : undefined} onClick={event => panel.current?.toggle(event)} />
    {unread > 0 && <Badge aria-label={`${unread} thông báo chưa đọc`} value={unread > 99 ? '99+' : unread} severity="danger" className={classes.badge} />}
    </span>
    <OverlayPanel ref={panel} id={id} className="tele-notifications" style={{ width: '22rem', maxWidth: 'calc(100vw - 1rem)' }}
      pt={{ root: { role: 'dialog', 'aria-label': labels.dialog }, content: { className: 'p-0' } }}
      onShow={() => { setOpen(true); onRefresh?.(); }} onHide={() => setOpen(false)}>
      <div className={classes.header}><h2 className={classes.heading}>{labels.title}</h2>
        <Button type="button" label={labels.markAll} text size="small" loading={marking}
          disabled={!unread || marking || loading || syncPending || error} onClick={() => void mark()} />
      </div>
      <div className={classes.list}>
        {syncPending && <div className="p-3"><Message severity="warn" text={labels.syncPending} /></div>}
        {loading ? <div role="status" aria-live="polite" aria-busy="true" className={classes.state}>
          <ProgressSpinner style={{ width: 40, height: 40 }} strokeWidth="4" /><p className={classes.stateText}>{labels.loading}</p>
        </div> : error && !notifications.length ? <div role="alert" className={classes.state}>
          <span className="text-red-400"><Icon name="error" size={40} /></span><p className={classes.stateText}>{labels.error}</p>
          <Button type="button" label={labels.retry} icon={options => <Icon name="refresh" className={options.iconProps.className} />} outlined size="small" onClick={onRefresh} />
        </div> : !notifications.length ? <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
          <span className="text-gray-300"><Icon name="notifications_off" size={40} /></span><p className="text-sm font-medium text-gray-700">{labels.empty}</p>
        </div> : <>
          {error && <div className="space-y-1 p-3"><Message severity="warn" text={labels.stale} />
            <Button type="button" label={labels.retry} icon={options => <Icon name="refresh" className={options.iconProps.className} />} text size="small" onClick={onRefresh} />
          </div>}
          <div className={classes.rows}>{notifications.map(item => {
            const kind = item.kind ?? (item.type === 'APPOINTMENT' ? 'result' : item.type === 'CHAT' ? 'message' : 'system');
            const level = item.level ?? 'info';
            return <Button key={item.id} type="button" text severity="secondary" disabled={marking} onClick={() => void mark(item)}
              className={`${classes.item} ${item.is_read ? classes.readItem : classes.unreadItem}`}>
              <span className={`${classes.icon} ${levelClasses[level] ?? levelClasses.info}`}>
                <Icon name={level === 'error' ? 'error' : kindIcons[kind] ?? kindIcons.system} />
              </span>
              <span className={classes.body}><span className={classes.titleRow}>
                <span className={`${classes.title} ${item.is_read ? classes.readTitle : classes.unreadTitle}`}>{item.title}</span>
                {!item.is_read && <span className={classes.unreadDot} />}
              </span>{item.content && <span className={classes.message}>{item.content}</span>}</span>
            </Button>;
          })}</div>
        </>}
      </div>
    </OverlayPanel>
  </>;
}
