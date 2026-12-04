import { Navigate, useLocation } from 'react-router-dom';
import { AulaEditorPage } from './AulaEditorPage';
import { ModulosPage } from './ModulosPage';
import { MODULOS_PATH, rotaDoEditor, rotaDosModulos } from './aulasRotas';
import './aulas.css';

/** Construtor de conteúdo do console (só `platform_admin`; o backend autoriza cada rota). */
export function AulasPage() {
  const { pathname } = useLocation();
  const editor = rotaDoEditor(pathname);
  if (editor) return <AulaEditorPage key={editor.aulaId} aulaId={editor.aulaId} passo={editor.passo} />;
  const modulos = rotaDosModulos(pathname);
  if (!modulos) return <Navigate to={MODULOS_PATH} replace />;
  return <ModulosPage rota={modulos} />;
}
