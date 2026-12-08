import { planoVazio, type PlanoAulaDocumento } from './plano-aula.contrato';
import {
  errosDeMateriais,
  pendenciasPlanoTurma,
} from './plano-aula-turma.regras';

const CHAVE = 'modulos/4/plano/0123456789abcdef01234567.pdf';
const OUTRA = 'modulos/4/plano/fedcba9876543210fedcba98.pdf';

const plano = (
  extra: Partial<PlanoAulaDocumento> = {},
): PlanoAulaDocumento => ({
  ...planoVazio(),
  roteiro: [{ id: 'p1', titulo: 'Abertura', minutos: 10, descricao: '' }],
  ...extra,
});

describe('P6: regras do plano da turma', () => {
  it('pede roteiro com títulos e perguntas preenchidas', () => {
    expect(pendenciasPlanoTurma(planoVazio()).map((p) => p.caminho)).toEqual([
      'roteiro',
    ]);
    const doc = plano({
      roteiro: [{ id: 'p1', titulo: '', minutos: 5, descricao: '' }],
      perguntas: ['Ok?', ''],
    });
    expect(pendenciasPlanoTurma(doc).map((p) => p.caminho)).toEqual([
      'roteiro[0].titulo',
      'perguntas[1]',
    ]);
    expect(pendenciasPlanoTurma(plano())).toEqual([]);
  });

  it('só aceita materiais que já existem no plano da SecurePlay ou da turma', () => {
    const secureplay = plano({
      materiais: [{ id: 'm1', nome: 'Cartões', arquivo: CHAVE }],
    });
    const ok = plano({
      materiais: [{ id: 'm1', nome: 'Meus cartões', arquivo: CHAVE }],
    });
    expect(errosDeMateriais(ok, [secureplay, null])).toEqual([]);
    const estranho = plano({
      materiais: [{ id: 'm2', nome: 'X', arquivo: OUTRA }],
    });
    expect(errosDeMateriais(estranho, [secureplay])).toEqual([
      {
        caminho: 'materiais[0].arquivo',
        mensagem: 'Material indisponível para esta turma',
      },
    ]);
    const semArquivo = plano({
      materiais: [{ id: 'm3', nome: 'Y', arquivo: null }],
    });
    expect(errosDeMateriais(semArquivo, [secureplay])).toHaveLength(1);
  });
});
