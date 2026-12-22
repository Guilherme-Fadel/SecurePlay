import { Link, useLocation } from 'react-router-dom';
import { AdminPageHeader } from '@/components/admin/AdminListLayout';
import { AmostrasPhishing } from './AmostrasPhishing';
import { ItensDados } from './ItensDados';
import { PerguntasQuiz } from './PerguntasQuiz';
import './jogos.css';

const ABAS = [
  { id: 'perguntas', rotulo: 'Quiz Relâmpago' },
  { id: 'phishing', rotulo: 'Detetives de Mensagens' },
  { id: 'dados', rotulo: 'Escudos dos Segredos' },
] as const;

/** Conteúdo dos jogos (só `platform_admin`; o backend autoriza): uma aba por jogo, com listagem e formulário. */
export function JogosPage() {
  const { pathname } = useLocation();
  const aba = ABAS.find((item) => pathname.replace(/\/+$/, '').endsWith(`/${item.id}`))?.id ?? 'perguntas';
  return <div className="admin-users-content">
    <AdminPageHeader title="Jogos" description="Perguntas, mensagens e itens que os jogos sorteiam. Itens desativados deixam de aparecer; perguntas do Quiz só aparecem para quem concluiu o desafio delas." />
    <nav className="admin-company-editor-tabs" aria-label="Jogos">
      {ABAS.map((item) => <Link key={item.id} to={`/admin/jogos/${item.id}`} aria-current={item.id === aba ? 'page' : undefined}>{item.rotulo}</Link>)}
    </nav>
    {aba === 'perguntas' && <PerguntasQuiz />}
    {aba === 'phishing' && <AmostrasPhishing />}
    {aba === 'dados' && <ItensDados />}
  </div>;
}
