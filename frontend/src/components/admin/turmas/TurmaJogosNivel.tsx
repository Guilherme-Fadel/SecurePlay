import { useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { FAIXAS_ETARIAS, JOGOS_COM_NIVEL, niveisDaFaixa, nivelDoSelect, rotuloDoNivel, type NivelJogo } from '@/lib/nivelJogo';
import { definirNiveisJogos, type JogosDaTurma } from '@/services/turmas';
import { mensagemDeErro } from './turmaUi';

interface TurmaJogosNivelProps {
  turmaId: number;
  /** Escola escolhida pela plataforma; ausente para admin e professor. */
  empresaId?: number;
  ativa: boolean;
  /** Suporte da plataforma: vê o nível sem salvar. */
  somenteLeitura?: boolean;
  jogos: JogosDaTurma;
  onSalvo: (jogos: JogosDaTurma) => void;
}

const valorDe = (nivel: NivelJogo | null | undefined, vazio: string) => (nivel ? String(nivel) : vazio);

/**
 * Nível dos jogos da turma (J8), na aba Jornada: professor vinculado e gestão. Sem trava, cada
 * aluno joga no próprio nível, ajustado pelo servidor. A faixa etária fica nos Dados da turma.
 */
export function TurmaJogosNivel({ turmaId, empresaId, ativa, somenteLeitura = false, jogos, onSalvo }: TurmaJogosNivelProps) {
  const [geral, setGeral] = useState(valorDe(jogos.nivel_jogos, 'auto'));
  const [porJogo, setPorJogo] = useState<Record<string, string>>(() => Object.fromEntries(JOGOS_COM_NIVEL.map(({ slug }) => [slug, valorDe(jogos.niveis_jogos[slug], 'turma')])));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const niveis = niveisDaFaixa(jogos.faixa_etaria);
  const faixa = FAIXAS_ETARIAS.find((item) => item.value === jogos.faixa_etaria)?.label ?? jogos.faixa_etaria;
  const alterado = geral !== valorDe(jogos.nivel_jogos, 'auto') || JOGOS_COM_NIVEL.some(({ slug }) => porJogo[slug] !== valorDe(jogos.niveis_jogos[slug], 'turma'));

  const salvar = async () => {
    setSalvando(true);
    setErro(null);
    setAviso(null);
    try {
      const salvo = await definirNiveisJogos(turmaId, {
        nivel_jogos: nivelDoSelect(geral),
        niveis_jogos: Object.fromEntries(JOGOS_COM_NIVEL.map(({ slug }) => [slug, nivelDoSelect(porJogo[slug])])),
      }, empresaId);
      setAviso('Nível dos jogos salvo.');
      onSalvo(salvo);
    } catch (error) {
      setErro(mensagemDeErro(error, 'Não foi possível salvar o nível dos jogos.'));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <section className="turma-jogos" aria-labelledby="turma-jogos-title">
      <h2 id="turma-jogos-title">Nível dos jogos</h2>
      <p>No automático, cada aluno começa no nível da idade e sobe ou desce conforme acerta. Travado, toda a turma joga no nível escolhido. Turma de {faixa}{jogos.faixa_etaria === '6-8' ? ': vai até o Médio' : ''}.</p>
      {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
      {aviso && <AdminFeedback>{aviso}</AdminFeedback>}
      <form className="turma-form" onSubmit={(event) => { event.preventDefault(); void salvar(); }}>
        <fieldset className="admin-form-grid" disabled={salvando || !ativa || somenteLeitura}>
          <label className="admin-console-setting-field"><span>Todos os jogos</span>
            <AppSelect aria-label="Nível de todos os jogos" value={geral} onChange={(event) => setGeral(event.target.value)}>
              <option value="auto">Automático</option>
              {niveis.map((nivel) => <option key={nivel} value={String(nivel)}>{rotuloDoNivel(nivel)}</option>)}
            </AppSelect>
          </label>
          {JOGOS_COM_NIVEL.map(({ slug, titulo }) => (
            <label key={slug} className="admin-console-setting-field"><span>{titulo}</span>
              <AppSelect aria-label={`Nível de ${titulo}`} value={porJogo[slug]} onChange={(event) => setPorJogo((atual) => ({ ...atual, [slug]: event.target.value }))}>
                <option value="turma">Igual a todos os jogos</option>
                {niveis.map((nivel) => <option key={nivel} value={String(nivel)}>{rotuloDoNivel(nivel)}</option>)}
              </AppSelect>
            </label>
          ))}
        </fieldset>
        {ativa && !somenteLeitura && <div className="admin-console-setting-actions">
          <AppButton type="submit" disabled={salvando || !alterado}>{salvando ? 'Salvando…' : 'Salvar nível'}</AppButton>
        </div>}
      </form>
    </section>
  );
}
