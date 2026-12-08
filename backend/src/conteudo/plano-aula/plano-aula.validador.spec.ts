import { planoVazio } from './plano-aula.contrato';
import {
  chaveMaterialValida,
  pendenciasPlano,
  validarPlano,
} from './plano-aula.validador';

const CHAVE = 'planos/4/0123456789abcdef01234567.pdf';

const valido = () => ({
  ...planoVazio(),
  objetivo: 'Reconhecer mensagens falsas.',
  roteiro: [
    {
      id: 'abertura',
      titulo: 'Abertura',
      minutos: 10,
      descricao: 'Converse com a turma.\n\n- Mostre o exemplo\n- Pergunte',
    },
  ],
  atividade_offline: 'Cartões em grupo.',
  perguntas: ['O que você faria?'],
  materiais: [{ id: 'cartoes', nome: 'Cartões', arquivo: CHAVE }],
  bncc: [1, 5],
});

const caminhos = (valor: unknown, moduloId = 4) => {
  const r = validarPlano(valor, { empresaId: moduloId });
  return r.ok ? [] : r.erros.map((e) => e.caminho);
};

describe('P6: validação do plano de aula', () => {
  it('aceita o plano completo e o vazio (rascunho)', () => {
    const r = validarPlano(valido(), { empresaId: 4 });
    expect(r.ok && r.documento).toEqual(valido());
    expect(validarPlano(planoVazio(), { empresaId: 4 }).ok).toBe(true);
  });

  it('recusa campos desconhecidos, schema errado e tipos inválidos', () => {
    expect(caminhos({ ...valido(), html: '<b>x</b>' })).toContain('plano.html');
    expect(caminhos({ ...valido(), schema: 2 })).toEqual(['schema']);
    expect(
      caminhos({
        ...valido(),
        roteiro: [{ ...valido().roteiro[0], minutos: 0, extra: 1 }],
      }),
    ).toEqual(expect.arrayContaining(['roteiro[0].minutos']));
    expect(
      caminhos({
        ...valido(),
        roteiro: [{ ...valido().roteiro[0], minutos: 241 }],
      }),
    ).toEqual(['roteiro[0].minutos']);
  });

  it('texto puro: HTML e quebra de linha em campo de uma linha são recusados', () => {
    expect(
      caminhos({ ...valido(), objetivo: '<script>alert(1)</script>' }),
    ).toEqual(['objetivo']);
    expect(caminhos({ ...valido(), perguntas: ['linha\noutra'] })).toEqual([
      'perguntas[0]',
    ]);
  });

  it('material: só chave do próprio módulo, gerada pelo upload, PDF ou imagem', () => {
    expect(chaveMaterialValida(CHAVE, 4)).toBe(true);
    expect(chaveMaterialValida(CHAVE, 5)).toBe(false);
    expect(
      chaveMaterialValida('planos/4/0123456789abcdef01234567.html', 4),
    ).toBe(false);
    expect(chaveMaterialValida('https://evil.example/a.pdf', 4)).toBe(false);
    expect(chaveMaterialValida('planos/4/../../x.pdf', 4)).toBe(false);
    expect(
      caminhos({
        ...valido(),
        materiais: [{ id: 'm', nome: 'x', arquivo: 'planos/5/a.pdf' }],
      }),
    ).toEqual(['materiais[0].arquivo']);
  });

  it('limites: até 15 passos, 15 perguntas, 10 materiais e 10 habilidades', () => {
    const passo = valido().roteiro[0];
    expect(
      caminhos({
        ...valido(),
        roteiro: Array.from({ length: 16 }, (_, i) => ({
          ...passo,
          id: `p${i}`,
        })),
      }),
    ).toEqual(['roteiro']);
    expect(
      caminhos({
        ...valido(),
        bncc: Array.from({ length: 11 }, (_, i) => i + 1),
      }),
    ).toEqual(['bncc']);
    expect(caminhos({ ...valido(), bncc: [1, 1] })).toEqual(['bncc[1]']);
    expect(caminhos({ ...valido(), bncc: [0, 1.5] })).toEqual([
      'bncc[0]',
      'bncc[1]',
    ]);
  });

  it('pendências para salvar: objetivo, atividade, roteiro, perguntas e materiais', () => {
    expect(pendenciasPlano(valido())).toEqual([]);
    expect(pendenciasPlano(planoVazio()).map((p) => p.caminho)).toEqual([
      'objetivo',
      'atividade_offline',
      'roteiro',
    ]);
    expect(
      pendenciasPlano({
        ...valido(),
        objetivo: '  ',
        atividade_offline: '\n',
      }).map((p) => p.caminho),
    ).toEqual(['objetivo', 'atividade_offline']);
    expect(
      pendenciasPlano({
        ...valido(),
        roteiro: [{ ...valido().roteiro[0], titulo: '' }],
        perguntas: [''],
        materiais: [{ id: 'm', nome: '', arquivo: null }],
      }).map((p) => p.caminho),
    ).toEqual([
      'roteiro[0].titulo',
      'perguntas[0]',
      'materiais[0].nome',
      'materiais[0].arquivo',
    ]);
  });
});
