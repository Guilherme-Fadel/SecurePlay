import { useLocation, useNavigate } from 'react-router-dom';
import { AdminPageHeader } from '@/components/admin/AdminListLayout';
import type { AdminAchievement } from '@/services/adminAchievements';
import { formNavigationState, openFormOf } from './adminAchievementsModel';
import { AchievementFormPage } from './AchievementFormPage';
import { AchievementsList } from './AchievementsList';
import '@/components/admin/collectibles/collectibles.css';
import './achievements.css';

/**
 * Conquistas do console (só `platform_admin`; o backend autoriza): listagem em cartões e, sobre ela, o formulário
 * de cadastro/edição guardado no histórico, como em Colecionáveis. Voltar do formulário remonta a listagem.
 */
export function AchievementsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const form = openFormOf(location.state);
  const openForm = (record?: AdminAchievement) => navigate(location.pathname, { state: formNavigationState({ record }) });
  // Chave estável: salvar troca o registro do histórico, mas o formulário não deve remontar.
  if (form) return <AchievementFormPage key="form" record={form.record} onBack={() => navigate(-1)} onDeleted={() => navigate(-1)}
    onSaved={(row) => navigate(location.pathname, { replace: true, state: formNavigationState({ record: row }) })} />;
  return <div className="admin-users-content">
    <AdminPageHeader title="Conquistas" description="Figurinhas do álbum que os alunos ganham ao cumprir uma meta. Só as ativas aparecem para quem ainda não ganhou." />
    <AchievementsList onCreate={() => openForm()} onEdit={(row) => openForm(row)} />
  </div>;
}
