import { useLocation } from 'react-router-dom';
import { AulaEditorPage } from './AulaEditorPage';
import { AulasListPage } from './AulasListPage';
import { rotaDoEditor } from './aulasRotas';
import './aulas.css';

/** Construtor de aulas do console (só `platform_admin`; o backend autoriza cada rota). */
export function AulasPage() {
  const { pathname } = useLocation();
  const rota = rotaDoEditor(pathname);
  if (!rota) return <AulasListPage />;
  return <AulaEditorPage key={rota.aulaId} aulaId={rota.aulaId} passo={rota.passo} />;
}
