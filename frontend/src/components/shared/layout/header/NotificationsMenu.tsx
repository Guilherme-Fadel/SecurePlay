import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { useNotification } from '@/hooks/useNotification';
import { timeAgo, type Notification } from '@/services/notification';
import { BrandCharacter } from '@/components/shared/BrandCharacter';
import conquistaArt from '@/assets/static/notifications/conquista.webp';
import certificadoArt from '@/assets/static/notifications/certificado.webp';
import progressoArt from '@/assets/static/notifications/progresso.webp';
import rankingArt from '@/assets/static/notifications/ranking.webp';
import turmaArt from '@/assets/static/notifications/turma.webp';
import segurancaArt from '@/assets/static/notifications/seguranca.webp';
import gestaoArt from '@/assets/static/notifications/gestao.webp';
import { RailPopover } from './RailPopover';

const PANEL_ID = 'sp-rail-notifications';

interface NotificationsMenuProps {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  /** `rail`: trilho do aluno (padrão). `console`: barra do topo do console administrativo. */
  variant?: 'rail' | 'console';
}

type Kind = 'conquista' | 'certificado' | 'progresso' | 'ranking' | 'turma' | 'seguranca' | 'gestao' | 'aviso';

/* Cada tipo tem uma arte pixel do próprio sistema (miniaturas em assets/static/notifications)
   e um rótulo curto; o aviso usa o personagem da marca, que "dá o recado". */
const KINDS: Record<Kind, { label: string; art: string | null }> = {
  conquista: { label: 'Conquista', art: conquistaArt },
  certificado: { label: 'Certificado', art: certificadoArt },
  progresso: { label: 'Progresso', art: progressoArt },
  ranking: { label: 'Ranking', art: rankingArt },
  turma: { label: 'Turma', art: turmaArt },
  seguranca: { label: 'Segurança', art: segurancaArt },
  gestao: { label: 'Gestão', art: gestaoArt },
  aviso: { label: 'Recado', art: null },
};

function getKind(item: Notification): Kind {
  const type = item.type.toLowerCase();
  if (type === 'conquista' && /certificado/i.test(item.title)) return 'certificado';
  if (type in KINDS) return type as Kind;

  // Valores antigos gravados antes dos tipos fechados.
  if (type.includes('alert') || type.includes('seguran')) return 'seguranca';
  if (type.includes('conquista') || type.includes('reward')) return 'conquista';
  return 'aviso';
}

function NotificationArt({ kind }: { kind: Kind }) {
  const { art } = KINDS[kind];
  return (
    <span className="notification-art" aria-hidden="true">
      {art
        ? <img src={art} alt="" width={40} height={40} decoding="async" draggable={false} />
        : <BrandCharacter className="notification-art-character" expression="open" />}
    </span>
  );
}

// O backend já valida o link; aqui só se aceita rota interna do app.
function internalLink(link: Notification['link']): string | null {
  return typeof link === 'string' && link.startsWith('/') && !link.startsWith('//') ? link : null;
}

export function NotificationsMenu({ open, onToggle, onClose, variant = 'rail' }: NotificationsMenuProps) {
  const isConsole = variant === 'console';
  const {
    notification,
    loading,
    hasUnread,
    unreadCount,
    markAsRead,
    markAllAsRead,
  } = useNotification();
  const navigate = useNavigate();

  const handleMarkAllAsRead = async () => {
    try {
      await markAllAsRead();
    } catch {
      // A próxima atualização da lista preserva o estado correto caso a requisição falhe.
    }
  };

  const handleOpenItem = async (item: Notification) => {
    const target = internalLink(item.link);
    if (!item.readed) {
      try {
        await markAsRead(item.id);
      } catch {
        // Falha ao marcar como lida não impede a navegação.
      }
    }
    if (target) {
      onClose();
      navigate(target);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={onToggle}
        className={isConsole ? 'admin-console-icon-button admin-console-bell' : 'sp-rail-account-button'}
        aria-label={hasUnread ? `Abrir notificações, ${unreadCount} não lidas` : 'Abrir notificações'}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? PANEL_ID : undefined}
        title="Notificações"
      >
        <Bell size={20} aria-hidden="true" />
        {hasUnread && (
          <span className={isConsole ? 'admin-console-bell-badge' : 'sp-rail-badge'} aria-hidden="true">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <RailPopover id={PANEL_ID} label="Notificações" className={isConsole ? 'notification-popover is-console' : 'notification-popover'} onClose={onClose}>
          <div className="notification-popover-header">
            <div className="notification-popover-title">
              <h3>Notificações</h3>
              <p>{hasUnread ? `${unreadCount} nova${unreadCount > 1 ? 's' : ''}` : 'Tudo em dia'}</p>
            </div>
            {hasUnread && (
              <button type="button" className="notification-read-all" onClick={handleMarkAllAsRead}>
                Marcar como lidas
              </button>
            )}
          </div>

          <div className="notification-list" aria-live="polite">
            {loading && (
              <div className="notification-loading">Atualizando notificações...</div>
            )}
            {!loading && notification.length === 0 && (
              <div className="notification-empty">
                <BrandCharacter className="notification-empty-character" expression="sleepy" />
                <strong>Nada de novo por aqui</strong>
                <p>Conquistas, aulas liberadas e recados da turma aparecem neste espaço.</p>
              </div>
            )}
            {!loading && notification.map((item) => {
              const kind = getKind(item);

              return (
              <button
                type="button"
                key={item.id}
                onClick={() => void handleOpenItem(item)}
                className={`notification-item is-${kind} ${!item.readed ? 'is-unread' : ''}`}
              >
                <NotificationArt kind={kind} />
                <span className="notification-item-content">
                  <span className="notification-item-meta">
                    <span className="notification-item-kind">{KINDS[kind].label}</span>
                    <span className="notification-item-time">{timeAgo(item.created_at)}</span>
                  </span>
                  <strong className="notification-item-title">{item.title}</strong>
                  <span className="notification-item-message">{item.message}</span>
                </span>
                {!item.readed && <span className="notification-item-dot"><span className="sr-only">Nova</span></span>}
              </button>
              );
            })}
          </div>
        </RailPopover>
      )}
    </>
  );
}
