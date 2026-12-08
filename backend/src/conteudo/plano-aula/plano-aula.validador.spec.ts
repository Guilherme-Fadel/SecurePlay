import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { planoVazio } from './plano-aula.contrato';
import {
  chaveMaterialValida,
  pendenciasPlano,
  validarPlano,
} from './plano-aula.validador';
import { PlanoAulaTurmaService } from './plano-aula-turma.service';
import { StatusVersao } from '../aula-versao/aula-versao.entity';

const CHAVE = 'modulos/4/plano/0123456789abcdef01234567.pdf';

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
  const r = validarPlano(valor, { moduloId });
  return r.ok ? [] : r.erros.map((e) => e.caminho);
};

describe('P6: validação do plano de aula', () => {
  it('aceita o plano completo e o vazio (rascunho)', () => {
    const r = validarPlano(valido(), { moduloId: 4 });
    expect(r.ok && r.documento).toEqual(valido());
    expect(validarPlano(planoVazio(), { moduloId: 4 }).ok).toBe(true);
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
      chaveMaterialValida('modulos/4/plano/0123456789abcdef01234567.html', 4),
    ).toBe(false);
    expect(chaveMaterialValida('https://evil.example/a.pdf', 4)).toBe(false);
    expect(chaveMaterialValida('modulos/4/plano/../../x.pdf', 4)).toBe(false);
    expect(
      caminhos({
        ...valido(),
        materiais: [{ id: 'm', nome: 'x', arquivo: 'modulos/5/plano/a.pdf' }],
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

  it('pendências para publicar: roteiro, títulos, perguntas e materiais', () => {
    expect(pendenciasPlano(valido())).toEqual([]);
    expect(pendenciasPlano(planoVazio()).map((p) => p.caminho)).toEqual([
      'roteiro',
    ]);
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

describe('P6: leitura do plano na turma (escopo)', () => {
  const publicada = {
    id: 1,
    modulo_id: 4,
    numero: 2,
    status: StatusVersao.PUBLICADA,
    publicado_em: new Date('2026-12-01T12:00:00Z'),
    conteudo: valido(),
  };

  const montar = (opcoes: {
    podeVer?: boolean;
    naJornada?: boolean;
    versao?: unknown;
    adaptado?: unknown;
  }) => {
    const repos = new Map<string, Record<string, jest.Mock>>([
      [
        'PlanoAulaTurma',
        { findOne: jest.fn().mockResolvedValue(opcoes.adaptado ?? null) },
      ],
      [
        'TurmaModulo',
        { exists: jest.fn().mockResolvedValue(opcoes.naJornada ?? true) },
      ],
      [
        'Modulo',
        {
          findOne: jest
            .fn()
            .mockResolvedValue({ id: 4, title: 'Golpes', active: true }),
        },
      ],
      [
        'PlanoAulaVersao',
        {
          findOne: jest
            .fn()
            .mockResolvedValue('versao' in opcoes ? opcoes.versao : publicada),
        },
      ],
      [
        'BnccHabilidade',
        {
          find: jest.fn().mockResolvedValue([
            {
              id: 5,
              codigo: 'CG5',
              descricao: 'Cultura digital',
              eixo: 'Competência geral',
              ano_inicial: null,
              ano_final: null,
              ativo: true,
            },
          ]),
        },
      ],
    ]);
    const manager = {
      getRepository: (entidade: { name: string }) => repos.get(entidade.name),
    };
    const acesso = {
      carregarAtor: jest.fn().mockResolvedValue({ id: 5, role: 'teacher' }),
      assertPodeVerTurma: jest
        .fn()
        .mockImplementation(() =>
          opcoes.podeVer === false
            ? Promise.reject(new ForbiddenException())
            : Promise.resolve({ id: 7, nome: '5º A', ativa: true }),
        ),
    };
    const s3 = {
      generatePresignedGetUrl: jest
        .fn()
        .mockImplementation((k: string) => Promise.resolve(`https://s3/${k}`)),
    };
    const service = new PlanoAulaTurmaService(
      { manager } as never,
      s3 as never,
      acesso as never,
      { registrar: jest.fn() } as never,
    );
    return { service, acesso, repos };
  };

  it('fora do escopo da turma: 403 antes de ler o plano', async () => {
    const { service, repos } = montar({ podeVer: false });
    await expect(service.planoDaTurma(5, 7, 4)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(repos.get('PlanoAulaVersao')!.findOne).not.toHaveBeenCalled();
  });

  it('plano adaptado pela turma tem prioridade sobre o da SecurePlay', async () => {
    const adaptado = {
      id: 9,
      turma_id: 7,
      modulo_id: 4,
      revisao: 3,
      updated_at: new Date('2026-12-08T12:00:00Z'),
      conteudo: { ...valido(), objetivo: 'Objetivo da turma', materiais: [] },
    };
    const r = await montar({ adaptado }).service.planoDaTurma(5, 7, 4);
    expect(r).toMatchObject({
      origem: 'turma',
      numero: null,
      objetivo: 'Objetivo da turma',
      tem_plano_secureplay: true,
      pode_editar: true,
      materiais: [],
    });
  });

  it('sem plano da SecurePlay, a turma com plano próprio ainda vê o dela', async () => {
    const adaptado = {
      id: 9,
      revisao: 1,
      updated_at: new Date(),
      conteudo: { ...valido(), materiais: [] },
    };
    const r = await montar({ versao: null, adaptado }).service.planoDaTurma(
      5,
      7,
      4,
    );
    expect(r).toMatchObject({ origem: 'turma', tem_plano_secureplay: false });
  });

  it('módulo fora da jornada ou sem plano publicado: 404', async () => {
    await expect(
      montar({ naJornada: false }).service.planoDaTurma(5, 7, 4),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      montar({ versao: null }).service.planoDaTurma(5, 7, 4),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('devolve o publicado com duração, links temporários e habilidades', async () => {
    const r = await montar({}).service.planoDaTurma(5, 7, 4);
    expect(r).toMatchObject({
      modulo: { id: 4, titulo: 'Golpes' },
      origem: 'secureplay',
      numero: 2,
      duracao_minutos: 10,
      materiais: [
        {
          id: 'cartoes',
          nome: 'Cartões',
          tipo: 'pdf',
          url: `https://s3/${CHAVE}`,
        },
      ],
      bncc: [{ id: 5, codigo: 'CG5' }],
    });
    expect(JSON.stringify(r)).not.toContain('"arquivo"');
  });
});
