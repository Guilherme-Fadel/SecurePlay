import { useState } from 'react';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { adminQueryKey } from '@/lib/adminCache';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppInput } from '@/components/ui/forms/AppInput';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import {
  anonimizarUsuario, exportarDadosUsuario, obterPrivacidadeUsuario, registrarConsentimento,
  type StatusConsentimento,
} from '@/services/privacidade';
import { useSomenteLeitura } from '@/hooks/useSomenteLeitura';
import { dataHora } from './acessoFormat';
import './usuario-atividade.css';

const ROTULO: Record<StatusConsentimento, string> = {
  nao_exigido: 'Não exigido',
  pendente: 'Pendente: falta registrar o consentimento do responsável',
  confirmado: 'Confirmado',
  revogado: 'Revogado pelo responsável',
};

function baixarJson(nome: string, conteudo: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(conteudo, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  link.click();
  URL.revokeObjectURL(url);
}

/** Privacidade da conta: aceite dos termos, consentimento do responsável, cópia dos dados e anonimização. */
export function UsuarioPrivacidadePanel({ usuarioId, empresaId, onAnonimizado }: { usuarioId: number; empresaId?: number; onAnonimizado?: () => void }) {
  const somenteLeitura = useSomenteLeitura();
  const { data, loading, error, refetch } = useCachedQuery(adminQueryKey('users', empresaId, { privacidade: usuarioId }), () => obterPrivacidadeUsuario(usuarioId, empresaId));
  const [status, setStatus] = useState<StatusConsentimento>('confirmado');
  const [observacao, setObservacao] = useState('');
  const [motivo, setMotivo] = useState('');
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ erro: boolean; texto: string } | null>(null);

  const executar = async (acao: () => Promise<string>) => {
    setOcupado(true);
    setAviso(null);
    try {
      const texto = await acao();
      if (texto) setAviso({ erro: false, texto });
    } catch (e) {
      const mensagem = (e as { response?: { data?: { message?: string | string[] } } }).response?.data?.message;
      setAviso({ erro: true, texto: `Não foi possível concluir. ${Array.isArray(mensagem) ? mensagem[0] : mensagem ?? ''}`.trim() });
    } finally {
      setOcupado(false);
    }
  };

  if (loading && !data) return <section className="usuario-atividade" role="status">Carregando privacidade...</section>;
  if (error && !data) return <section className="usuario-atividade" role="alert">Não foi possível carregar a privacidade. <AppButton variant="ghost" size="sm" onClick={refetch}>Tentar novamente</AppButton></section>;
  if (!data) return null;
  const aluno = data.role === 'user';
  // Suporte só consulta: sem consentimento, cópia dos dados nem anonimização.
  const edita = !somenteLeitura;
  const anonimizada = Boolean(data.anonimizado_em);

  return <section className="usuario-atividade" aria-busy={ocupado}>
    <header><h2>Privacidade e dados pessoais</h2><p>Registros exigidos pela LGPD. Toda cópia de dados, consentimento e anonimização fica na auditoria.</p></header>
    <dl className="usuario-atividade-acessos">
      <div><dt>Termos aceitos</dt><dd><strong>{data.termos_versao ? `Versão ${data.termos_versao}` : 'Sem registro'}</strong><small>{dataHora(data.termos_aceitos_em)}</small></dd></div>
      {aluno && <div><dt>Consentimento do responsável</dt><dd><strong>{ROTULO[data.consentimento_status]}</strong><small>{data.consentimento_registrado_em ? `${dataHora(data.consentimento_registrado_em)}${data.consentimento_observacao ? ` · ${data.consentimento_observacao}` : ''}` : 'Menores de 13 anos precisam de consentimento'}</small></dd></div>}
      {anonimizada && <div><dt>Conta</dt><dd><strong>Anonimizada</strong><small>{dataHora(data.anonimizado_em)}</small></dd></div>}
    </dl>
    {aviso && <p className="usuario-atividade-nota" role={aviso.erro ? 'alert' : 'status'}>{aviso.texto}</p>}
    {edita && aluno && !anonimizada && <form className="admin-user-reason-form" onSubmit={(event) => {
      event.preventDefault();
      void executar(async () => {
        await registrarConsentimento(usuarioId, status, observacao, empresaId);
        setObservacao('');
        refetch();
        return 'Consentimento registrado.';
      });
    }}>
      <label htmlFor={`consentimento-${usuarioId}`}>Registrar consentimento do responsável</label>
      <AppSelect id={`consentimento-${usuarioId}`} value={status} onChange={(event) => setStatus(event.target.value as StatusConsentimento)} disabled={ocupado}>
        <option value="confirmado">Confirmado</option><option value="revogado">Revogado</option><option value="pendente">Voltar para pendente</option>
      </AppSelect>
      <AppInput aria-label="Como o consentimento foi obtido" maxLength={255} value={observacao} onChange={(event) => setObservacao(event.target.value)} placeholder="Ex.: termo assinado e arquivado pela escola em 03/12" disabled={ocupado} required={status === 'confirmado'} />
      <div className="flex flex-wrap gap-2"><AppButton type="submit" size="sm" disabled={ocupado}>Salvar consentimento</AppButton></div>
    </form>}
    {edita && !anonimizada && <div className="flex flex-wrap gap-2">
      <AppButton variant="ghost" size="sm" disabled={ocupado} onClick={() => void executar(async () => {
        baixarJson(`dados-usuario-${usuarioId}.json`, await exportarDadosUsuario(usuarioId, empresaId));
        return 'Cópia dos dados baixada. Guarde com cuidado: contém dados pessoais.';
      })}>Baixar cópia dos dados (JSON)</AppButton>
      {!confirmando && <AppButton variant="ghost" size="sm" disabled={ocupado} onClick={() => setConfirmando(true)}>Anonimizar conta</AppButton>}
    </div>}
    {edita && confirmando && !anonimizada && <form className="admin-user-reason-form" onSubmit={(event) => {
      event.preventDefault();
      void executar(async () => {
        await anonimizarUsuario(usuarioId, motivo, empresaId);
        setConfirmando(false);
        setMotivo('');
        onAnonimizado?.();
        refetch();
        return 'Conta anonimizada. Nome, e-mail, telefone, nascimento e acesso foram removidos; o progresso permanece sem identificação.';
      });
    }}>
      <label htmlFor={`anonimizar-${usuarioId}`}>Anonimizar remove nome, e-mail, telefone, nascimento, apelido e acesso, e não pode ser desfeito. Informe o motivo (ex.: pedido do responsável em 03/12).</label>
      <AppInput id={`anonimizar-${usuarioId}`} required minLength={5} maxLength={300} value={motivo} onChange={(event) => setMotivo(event.target.value)} disabled={ocupado} />
      <div className="flex flex-wrap gap-2">
        <AppButton type="submit" size="sm" disabled={ocupado || motivo.trim().length < 5}>Confirmar anonimização</AppButton>
        <AppButton type="button" variant="ghost" size="sm" disabled={ocupado} onClick={() => { setConfirmando(false); setMotivo(''); }}>Cancelar</AppButton>
      </div>
    </form>}
  </section>;
}
