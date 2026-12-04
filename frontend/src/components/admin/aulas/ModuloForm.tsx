import { useState } from 'react';
import { isAxiosError } from 'axios';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppInput } from '@/components/ui/forms/AppInput';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { FieldError } from '@/components/admin/collectibles/FormSection';
import { mensagemDeErro } from '@/components/admin/turmas/turmaUi';
import { atualizarModulo, criarModulo, excluirModulo, type DificuldadeModulo, type ModuloDados, type ModuloDetalheAdmin } from '@/services/adminAulas';
import { ArteModuloCampo } from './ArteModuloCampo';

export const NOME_NIVEL: Record<DificuldadeModulo, string> = { iniciante: 'Fácil', intermediario: 'Médio', avancado: 'Difícil' };

const VAZIO: ModuloDados = { title: '', description: '', category: '', learning_path: 'principal', difficulty: 'iniciante', xp_bonus: 0, active: false, arte: null };

const doDetalhe = (m: ModuloDetalheAdmin): ModuloDados => ({
  title: m.title, description: m.description ?? '', category: m.category ?? '', learning_path: m.learning_path,
  difficulty: m.difficulty, xp_bonus: m.xp_bonus, active: m.active, arte: m.arte,
});

function errosDe(error: unknown): Record<string, string> {
  if (!isAxiosError(error)) return {};
  const lista: unknown = (error.response?.data as { erros?: unknown } | undefined)?.erros;
  return Array.isArray(lista) ? Object.fromEntries(lista.map((e: { caminho: string; mensagem: string }) => [e.caminho, e.mensagem])) : {};
}

interface ModuloFormProps {
  /** Ausente: cadastro de módulo novo. */
  modulo?: ModuloDetalheAdmin;
  trilhas: string[];
  totalAulas?: number;
  onSalvo: (modulo: ModuloDetalheAdmin) => void;
  onExcluido?: () => void;
}

/** Cadastro e edição do módulo: nome, descrição, categoria, trilha, nível, bônus, arte e visibilidade. */
export function ModuloForm({ modulo, trilhas, totalAulas = 0, onSalvo, onExcluido }: ModuloFormProps) {
  const [form, setForm] = useState<ModuloDados>(() => (modulo ? doDetalhe(modulo) : VAZIO));
  const [previa, setPrevia] = useState<string | null>(modulo?.arte_url ?? null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState<{ erro: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const set = (patch: Partial<ModuloDados>) => { setForm((f) => ({ ...f, ...patch })); setAviso(null); };
  const opcoesTrilha = [...new Set(['principal', ...trilhas, form.learning_path])];

  const salvar = async () => {
    if (!form.title.trim()) { setErros({ title: 'Informe o nome do módulo' }); return; }
    setOcupado(true);
    setErros({});
    try {
      const dados = { ...form, title: form.title.trim() };
      const salvo = modulo ? await atualizarModulo(modulo.id, dados) : await criarModulo(dados);
      setAviso({ erro: false, texto: modulo ? 'Módulo salvo.' : 'Módulo criado.' });
      onSalvo(salvo);
    } catch (error) {
      setErros(errosDe(error));
      setAviso({ erro: true, texto: mensagemDeErro(error, 'Não foi possível salvar o módulo.') });
    } finally {
      setOcupado(false);
    }
  };

  const excluir = async () => {
    if (!modulo) return;
    setOcupado(true);
    try { await excluirModulo(modulo.id); onExcluido?.(); } catch (error) {
      setAviso({ erro: true, texto: mensagemDeErro(error, 'Não foi possível excluir o módulo.') });
      setOcupado(false);
    }
  };

  return <section className="admin-console-settings-card" aria-label="Dados do módulo">
    {aviso && <AdminFeedback variant={aviso.erro ? 'error' : 'success'}>{aviso.texto}</AdminFeedback>}
    <fieldset className="collectible-form-fieldset" disabled={ocupado}>
      <div className="admin-form-grid collectible-form-grid">
        <label className="admin-console-setting-field is-wide"><span>Nome do módulo</span>
          <AppInput value={form.title} maxLength={150} aria-invalid={erros.title ? true : undefined} onChange={(e) => set({ title: e.target.value })} />
          <FieldError>{erros.title}</FieldError>
        </label>
        <label className="admin-console-setting-field is-wide"><span>Descrição</span>
          <textarea className="app-text-input collectible-textarea" rows={3} maxLength={1000} value={form.description} aria-invalid={erros.description ? true : undefined} onChange={(e) => set({ description: e.target.value })} />
          <FieldError>{erros.description}</FieldError>
        </label>
        <label className="admin-console-setting-field"><span>Categoria</span>
          <AppInput value={form.category} maxLength={100} aria-invalid={erros.category ? true : undefined} onChange={(e) => set({ category: e.target.value })} />
          {erros.category ? <FieldError>{erros.category}</FieldError> : <small>Ex.: Senhas, Golpes, Privacidade.</small>}
        </label>
        <label className="admin-console-setting-field"><span>Nível</span>
          <AppSelect aria-label="Nível" value={form.difficulty} onChange={(e) => set({ difficulty: e.target.value as DificuldadeModulo })}>
            {(Object.keys(NOME_NIVEL) as DificuldadeModulo[]).map((n) => <option key={n} value={n}>{NOME_NIVEL[n]}</option>)}
          </AppSelect>
        </label>
        <label className="admin-console-setting-field"><span>Trilha</span>
          <AppSelect aria-label="Trilha" value={form.learning_path} onChange={(e) => set({ learning_path: e.target.value })}>
            {opcoesTrilha.map((t) => <option key={t} value={t}>{t}</option>)}
          </AppSelect>
          <FieldError>{erros.learning_path}</FieldError>
        </label>
        <label className="admin-console-setting-field"><span>XP bônus ao concluir</span>
          <input className="app-text-input" type="number" min={0} max={10000} value={form.xp_bonus} onChange={(e) => set({ xp_bonus: Math.max(0, Math.min(10000, Math.round(Number(e.target.value) || 0))) })} />
          <small>O XP das aulas é somado sozinho{modulo ? ` (hoje ${modulo.xp_total} XP)` : ''}.</small>
        </label>
        <ArteModuloCampo moduloId={modulo?.id ?? null} arte={form.arte} arteUrl={previa} erro={erros.arte}
          onChange={(arte, url) => { set({ arte }); setPrevia(url); }} />
        {modulo && <label className="aula-check is-wide">
          <input type="checkbox" checked={form.active} onChange={(e) => set({ active: e.target.checked })} />
          <span>Visível para os alunos. Só aparecem as aulas publicadas.</span>
        </label>}
      </div>
    </fieldset>
    <div className="aula-adicionar">
      <AppButton disabled={ocupado} onClick={() => void salvar()}>{ocupado ? 'Salvando…' : modulo ? 'Salvar módulo' : 'Criar módulo'}</AppButton>
      {modulo && totalAulas === 0 && (confirmar
        ? <AppButton variant="secondary" className="collectible-danger-button" disabled={ocupado} onClick={() => void excluir()}>Confirmar exclusão</AppButton>
        : <AppButton variant="ghost" disabled={ocupado} onClick={() => setConfirmar(true)}>Excluir módulo</AppButton>)}
    </div>
    {!modulo && <small>O módulo nasce oculto. Crie as aulas e marque “Visível para os alunos” quando estiver pronto.</small>}
  </section>;
}
