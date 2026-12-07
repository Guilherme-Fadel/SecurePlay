import { useId, useRef, useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { Modal } from '@/components/ui/modal';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { adminQueryKey } from '@/lib/adminCache';
import { formatarAbertura } from '@/lib/brasiliaTime';
import {
  criarSalaAoVivo,
  detalheSalaAoVivo,
  encerrarSalaAoVivo,
  opcoesAoVivo,
  type OpcoesAoVivo,
  type SalaAberta,
  type SalaEncerradaResumo,
} from '@/services/aoVivo';
import { LETRAS, codigoEspacado, lerFonte, quantidadesPossiveis, valorDaFonte, type FonteAoVivo } from '@/components/aoVivo/aoVivoModel';
import { mensagemDeErro, type EscopoTurmas } from './turmaUi';

interface FormSala {
  tipo: FonteAoVivo;
  fonte: string;
  quantidade: string;
  tempo: string;
}

function perguntasDaFonte(opcoes: OpcoesAoVivo, valor: string): number {
  const fonte = lerFonte(valor);
  if (!fonte) return 0;
  const lista = fonte.fonte === 'aula' ? opcoes.aulas.map((aula) => ({ id: aula.aula_id, perguntas: aula.perguntas })) : opcoes.temas;
  return lista.find((item) => item.id === fonte.fonte_id)?.perguntas ?? 0;
}

const textoPerguntas = (total: number) => `${total} ${total === 1 ? 'pergunta' : 'perguntas'}`;

/** Nova sala: quiz de uma aula da jornada ou tema do Quiz Relâmpago, quantas perguntas e o tempo de cada uma. */
export function NovaSalaAoVivoDialog({ escopo, turmaId, onClose, onCriada }: { escopo: EscopoTurmas; turmaId: number; onClose: () => void; onCriada: (sala: { id: string; codigo: string }) => void }) {
  const ids = useId();
  const opcoes = useCachedQuery(adminQueryKey('classes', escopo.empresaId, { turmaId, aoVivoOpcoes: true }), () => opcoesAoVivo(turmaId));
  const [form, setForm] = useState<FormSala | null>(null);
  const [tocado, setTocado] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const emAndamento = useRef(false);
  const dados = opcoes.data;
  const atual: FormSala = form ?? { tipo: dados && !dados.aulas.length && dados.temas.length ? 'banco' : 'aula', fonte: '', quantidade: '', tempo: dados ? String(dados.tempo_padrao) : '' };
  const tipo = atual.tipo;
  const itens = !dados ? [] : tipo === 'aula'
    ? dados.aulas.map((aula) => ({ valor: valorDaFonte('aula', aula.aula_id), rotulo: `${aula.modulo_titulo} · ${aula.titulo} (${textoPerguntas(aula.perguntas)})` }))
    : dados.temas.map((tema) => ({ valor: valorDaFonte('banco', tema.id), rotulo: `${tema.titulo} (${textoPerguntas(tema.perguntas)})` }));
  const disponiveis = dados ? perguntasDaFonte(dados, atual.fonte) : 0;
  const quantidades = quantidadesPossiveis(disponiveis, dados?.max_perguntas ?? 0);
  const quantidade = atual.quantidade || String(quantidades[quantidades.length - 1] ?? '');
  const fonte = lerFonte(atual.fonte);
  const erroFonte = tocado && !fonte ? (tipo === 'aula' ? 'Escolha a aula.' : 'Escolha o módulo.') : undefined;

  const salvar = async () => {
    setTocado(true);
    if (!fonte || !dados || emAndamento.current) return;
    emAndamento.current = true;
    setSalvando(true);
    setErro(null);
    try {
      onCriada(await criarSalaAoVivo(turmaId, { ...fonte, tempo: Number(atual.tempo), quantidade: Number(quantidade) || undefined }));
    } catch (error) {
      setErro(mensagemDeErro(error, 'Não foi possível abrir a sala.'));
    } finally {
      emAndamento.current = false;
      setSalvando(false);
    }
  };

  const semFontes = !!dados && dados.aulas.length === 0 && dados.temas.length === 0;
  return (
    <Modal open onClose={salvando ? () => undefined : onClose} title="Nova sala ao vivo" maxWidth="520px">
      {opcoes.loading && !dados ? <LoadingIndicator label="Carregando quizzes" />
        : !dados ? <p role="alert">Não foi possível carregar os quizzes. <AppButton variant="ghost" size="sm" onClick={opcoes.refetch}>Tentar novamente</AppButton></p>
        : <form className="turma-schedule-form" noValidate onSubmit={(event) => { event.preventDefault(); void salvar(); }}>
          <p>Os alunos entram com o código pelo celular ou computador e respondem juntos, com o tempo correndo no projetor. Até {dados.max_participantes} alunos por sala. Não dá XP nem moedas.</p>
          {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
          {semFontes && <AdminFeedback variant="info">Ainda não há perguntas para jogar. Publique uma aula com quiz na jornada da turma ou cadastre perguntas no Quiz Relâmpago.</AdminFeedback>}
          <div className="turma-ao-vivo-campos">
            <label className="admin-console-setting-field turma-aviso-field">
              <span>De onde vêm as perguntas</span>
              <AppSelect value={tipo} disabled={salvando} onChange={(event) => setForm({ ...atual, tipo: event.target.value as FonteAoVivo, fonte: '', quantidade: '' })}>
                <option value="aula">Quiz de aula da jornada</option>
                <option value="banco">Quiz Relâmpago por módulo</option>
              </AppSelect>
            </label>
            <label className="admin-console-setting-field turma-aviso-field">
              <span>{tipo === 'aula' ? 'Aula' : 'Módulo'}</span>
              <AppSelect value={atual.fonte} disabled={salvando || itens.length === 0} aria-invalid={!!erroFonte} aria-describedby={`${ids}-fonte`} onChange={(event) => setForm({ ...atual, fonte: event.target.value, quantidade: '' })}>
                <option value="">{itens.length ? (tipo === 'aula' ? 'Escolha a aula' : 'Escolha o módulo') : 'Nenhum quiz disponível'}</option>
                {itens.map((item) => <option key={item.valor} value={item.valor}>{item.rotulo}</option>)}
              </AppSelect>
            </label>
          </div>
          <small id={`${ids}-fonte`} className={erroFonte ? 'turma-aviso-erro' : 'turma-hint'}>{erroFonte ?? (tipo === 'aula' ? 'Aulas publicadas da jornada desta turma que têm quiz.' : 'Temas do banco do Quiz Relâmpago, sorteados entre as perguntas do módulo.')}</small>
          <div className="turma-ao-vivo-campos">
            <label className="admin-console-setting-field turma-aviso-field">
              <span>Quantas perguntas</span>
              <AppSelect value={quantidade} disabled={salvando || !fonte} onChange={(event) => setForm({ ...atual, quantidade: event.target.value })}>
                {!fonte && <option value="">—</option>}
                {quantidades.map((valor) => <option key={valor} value={valor}>{String(valor)}</option>)}
              </AppSelect>
            </label>
            <label className="admin-console-setting-field turma-aviso-field">
              <span>Tempo por pergunta</span>
              <AppSelect value={atual.tempo} disabled={salvando} onChange={(event) => setForm({ ...atual, tempo: event.target.value })}>
                {dados.tempos.map((tempo) => <option key={tempo} value={tempo}>{`${tempo} segundos`}</option>)}
              </AppSelect>
            </label>
          </div>
          <div className="admin-console-setting-actions">
            <AppButton variant="ghost" type="button" disabled={salvando} onClick={onClose}>Cancelar</AppButton>
            <AppButton type="submit" disabled={salvando || semFontes}>{salvando ? 'Abrindo…' : 'Abrir sala'}</AppButton>
          </div>
        </form>}
    </Modal>
  );
}

/** Encerrar pelo console: o placar final é gravado e os alunos veem a posição final. */
export function EncerrarSalaAoVivoDialog({ escopo, turmaId, sala, onClose, onEncerrada }: { escopo: EscopoTurmas; turmaId: number; sala: SalaAberta; onClose: () => void; onEncerrada: () => void }) {
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const confirmar = async () => {
    setSalvando(true);
    setErro(null);
    try {
      await encerrarSalaAoVivo(turmaId, sala.id, escopo.empresaId);
      onEncerrada();
    } catch (error) {
      setErro(mensagemDeErro(error, 'Não foi possível encerrar a sala.'));
      setSalvando(false);
    }
  };
  return (
    <Modal open onClose={salvando ? () => undefined : onClose} title="Encerrar a sala?" maxWidth="440px">
      {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
      <p>A sala <strong>{codigoEspacado(sala.codigo)}</strong> ({sala.fonte_titulo}) fecha para todos. O resultado fica guardado na lista de salas encerradas.</p>
      <div className="admin-console-setting-actions">
        <AppButton variant="ghost" disabled={salvando} onClick={onClose}>Voltar</AppButton>
        <AppButton disabled={salvando} onClick={() => void confirmar()}>{salvando ? 'Encerrando…' : 'Encerrar sala'}</AppButton>
      </div>
    </Modal>
  );
}

/** Relatório de uma sala encerrada: % de acerto por pergunta e pontuação de cada aluno (nome real só para a gestão). */
export function DetalheSalaAoVivoDialog({ escopo, turmaId, sala, onClose }: { escopo: EscopoTurmas; turmaId: number; sala: SalaEncerradaResumo; onClose: () => void }) {
  const query = useCachedQuery(adminQueryKey('classes', escopo.empresaId, { turmaId, aoVivoDetalhe: sala.id }), () => detalheSalaAoVivo(turmaId, sala.id));
  const dados = query.data;
  return (
    <Modal open onClose={onClose} title={sala.fonte_titulo} maxWidth="680px">
      <div className="turma-tarefa-detalhe">
        <p className="turma-hint">{sala.fonte === 'aula' ? 'Quiz de aula' : 'Quiz Relâmpago'} · {formatarAbertura(sala.encerrada_em)} · {sala.tempo_pergunta} s por pergunta</p>
        <dl className="turma-painel-totais">
          <div><dt>Perguntas</dt><dd>{sala.total_perguntas}</dd></div>
          <div><dt>Alunos</dt><dd>{sala.participantes}</dd></div>
          <div><dt>Acerto médio</dt><dd>{sala.acerto_medio}%</dd></div>
        </dl>
        {query.loading && !dados ? <LoadingIndicator label="Carregando resultado" />
          : !dados ? <p role="alert">Não foi possível carregar o resultado. <AppButton variant="ghost" size="sm" onClick={query.refetch}>Tentar novamente</AppButton></p>
          : <>
            <h3 className="turma-desafio-subtitulo">Acerto por pergunta</h3>
            <ol className="turma-painel-lista turma-ao-vivo-perguntas">
              {dados.perguntas.map((pergunta, indice) => <li key={indice}>
                <strong>{indice + 1}. {pergunta.texto}</strong>
                <span className="turma-painel-num">{pergunta.percentual}%</span>
                <div className="turma-painel-barra" role="img" aria-label={`${pergunta.acertos} de ${pergunta.respostas} acertaram`}><span style={{ width: `${pergunta.percentual}%` }} /></div>
                <small>Certa: {LETRAS[pergunta.correta] ?? pergunta.correta + 1}) {pergunta.alternativas[pergunta.correta] ?? '—'} · {pergunta.acertos} de {pergunta.respostas} {pergunta.respostas === 1 ? 'resposta' : 'respostas'}</small>
              </li>)}
            </ol>
            <h3 className="turma-desafio-subtitulo">Pontuação dos alunos</h3>
            {dados.alunos.length === 0 ? <p className="turma-vazio">Nenhum aluno participou desta sala.</p>
              : <ol className="turma-painel-lista turma-tarefa-alunos">
                {dados.alunos.map((aluno) => <li key={aluno.id}>
                  <strong>{aluno.posicao}º · {aluno.name} ({aluno.apelido})</strong>
                  <span className="turma-painel-num">{aluno.pontos.toLocaleString('pt-BR')} pts</span>
                  <small>{aluno.acertos} de {sala.total_perguntas} certas · respondeu {aluno.respondidas}</small>
                </li>)}
              </ol>}
          </>}
      </div>
    </Modal>
  );
}
