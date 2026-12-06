import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { Role } from '../auth/roles.enum';
import { Empresa } from '../empresa/empresa.entity';
import { Usuario } from '../usuario/usuario.entity';
import { Turma } from './entities/turma.entity';
import { TurmaAluno } from './entities/turma-aluno.entity';
import { TurmaProfessor } from './entities/turma-professor.entity';
import { TurmaAcessoService } from './turma-acesso.service';
import { ImportacaoAlunosService } from './importacao-alunos.service';
import { senhaUtilizavel } from '../auth/senha-inutilizavel';
import { AVISO_JA_NA_ESCOLA } from './importacao-alunos';
import { ResponsavelAluno } from '../responsaveis/responsavel-aluno.entity';
import { EVENTO_RESPONSAVEIS_CADASTRADOS } from '../responsaveis/responsaveis-planilha';

jest.mock('../dashboard/ranking-history', () => ({
  ensurePendingRankingSeasonsClosed: jest.fn().mockResolvedValue(undefined),
}));

type Conta = Partial<Usuario> & { id: number };

/** Escola 10 (turma 1, professor 5 vinculado), escola 20 (turma 2), escola de teste (turma 3). */
function montar() {
  const turmas: Turma[] = [
    { id: 1, empresa_id: 10, nome: '5º A', ativa: true } as Turma,
    { id: 2, empresa_id: 20, nome: '6º B', ativa: true } as Turma,
    { id: 3, empresa_id: 30, nome: 'Teste', ativa: true } as Turma,
    { id: 4, empresa_id: 10, nome: 'Antiga', ativa: false } as Turma,
  ];
  const empresas = [
    { id: 10, system_key: null },
    { id: 20, system_key: null },
    { id: 30, system_key: 'free_trial' },
  ];
  const contas: Conta[] = [
    { id: 1, role: Role.ADMIN, empresa_id: 10, active: true },
    { id: 2, role: Role.ADMIN, empresa_id: 20, active: true },
    { id: 5, role: Role.TEACHER, empresa_id: 10, active: true },
    { id: 6, role: Role.TEACHER, empresa_id: 10, active: true },
    { id: 7, role: Role.USER, empresa_id: 10, active: true },
    {
      id: 9,
      role: Role.PLATFORM_ADMIN,
      empresa_id: null as never,
      active: true,
    },
    {
      id: 50,
      role: Role.USER,
      empresa_id: 10,
      active: true,
      name: 'Bruno Lima',
    },
    // Mesma escola, outra turma: só aviso na prévia da turma 1.
    {
      id: 51,
      role: Role.USER,
      empresa_id: 10,
      active: true,
      name: 'carla  DIAS',
    },
    // Outra escola: nunca aparece para a escola 10.
    {
      id: 52,
      role: Role.USER,
      empresa_id: 20,
      active: true,
      name: 'Ana Souza',
    },
  ];
  const vinculos: Array<{ usuario_id: number; turma_id: number }> = [
    { usuario_id: 50, turma_id: 1 },
    { usuario_id: 51, turma_id: 4 },
  ];
  const professores = [{ turma_id: 1, usuario_id: 5 }];
  let proximoId = 100;
  /** Leituras na ordem em que chegam ao banco, com a trava pedida; `<transação>` marca o início. */
  const leituras: string[] = [];
  const porId = <T extends { id: number }>(nome: string, lista: T[]) => ({
    findOne: jest.fn(
      ({ where, lock }: { where: { id: number }; lock?: { mode: string } }) => {
        leituras.push(`${nome}:${lock?.mode ?? 'sem trava'}`);
        return Promise.resolve(
          lista.find((item) => item.id === where.id) ?? null,
        );
      },
    ),
  });
  const repos = new Map<unknown, unknown>([
    [Turma, porId('Turma', turmas)],
    [Empresa, porId('Empresa', empresas)],
    [
      TurmaProfessor,
      {
        exists: jest.fn(({ where }: { where: (typeof professores)[0] }) => {
          leituras.push('TurmaProfessor:sem trava');
          return Promise.resolve(
            professores.some(
              (p) =>
                p.turma_id === where.turma_id &&
                p.usuario_id === where.usuario_id,
            ),
          );
        }),
      },
    ],
    [
      Usuario,
      {
        ...porId('Usuario', contas),
        createQueryBuilder: () => {
          const filtros: Record<string, unknown> = {};
          const qb = {
            select: () => qb,
            where: (_: string, params: Record<string, unknown>) => {
              Object.assign(filtros, params);
              return qb;
            },
            andWhere: (_: string, params?: Record<string, unknown>) => {
              Object.assign(filtros, params ?? {});
              return qb;
            },
            getRawMany: () =>
              Promise.resolve(
                contas
                  .filter(
                    (c) =>
                      !!c.name &&
                      c.empresa_id === filtros.empresaId &&
                      c.role === filtros.role,
                  )
                  .map((c) => ({ name: c.name })),
              ),
          };
          return qb;
        },
        create: (dados: Partial<Usuario>) => ({ ...dados }),
        save: jest.fn((novas: Conta[]) => {
          for (const nova of novas) {
            nova.id = ++proximoId;
            contas.push(nova);
          }
          return Promise.resolve(novas);
        }),
      },
    ],
    [
      TurmaAluno,
      {
        insert: jest.fn((linhas: typeof vinculos) => {
          vinculos.push(...linhas);
          return Promise.resolve();
        }),
        createQueryBuilder: () => {
          let turmaId = 0;
          let trava = 'sem trava';
          const qb = {
            setLock: (modo: string) => {
              trava = modo;
              return qb;
            },
            innerJoin: () => qb,
            select: () => qb,
            andWhere: () => qb,
            where: (_: string, params: { turmaId: number }) => {
              turmaId = params.turmaId;
              return qb;
            },
            getRawMany: () => {
              leituras.push(`TurmaAluno.nomes:${trava}`);
              return Promise.resolve(
                vinculos
                  .filter((v) => v.turma_id === turmaId)
                  .map((v) => ({
                    name: contas.find((c) => c.id === v.usuario_id)?.name,
                  })),
              );
            },
          };
          return qb;
        },
      },
    ],
  ]);
  const responsaveis: Array<Partial<ResponsavelAluno>> = [];
  repos.set(ResponsavelAluno, {
    create: (dados: Partial<ResponsavelAluno>) => ({ ...dados }),
    save: jest.fn((novas: Array<Partial<ResponsavelAluno>>) => {
      novas.forEach((nova, i) => (nova.id = 900 + responsaveis.length + i));
      responsaveis.push(...novas);
      return Promise.resolve(novas);
    }),
  });
  const manager = { getRepository: (entity: unknown) => repos.get(entity) };
  const dataSource = {
    manager,
    transaction: jest.fn((trabalho: (m: typeof manager) => unknown) => {
      leituras.push('<transação>');
      return Promise.resolve(trabalho(manager));
    }),
  };
  const audit = { registrar: jest.fn().mockResolvedValue(undefined) };
  const events = { emit: jest.fn() };
  const service = new ImportacaoAlunosService(
    dataSource as never,
    new TurmaAcessoService(dataSource as never),
    audit as never,
    events as never,
  );
  return {
    service,
    audit,
    contas,
    vinculos,
    dataSource,
    leituras,
    responsaveis,
    events,
  };
}

const ARQUIVO =
  'nome;apelido;data_nascimento\nAna Souza;Aninha;20/03/2015\nBruno Lima;;\nCarla Dias;;01/01/2010\nAl;;';

describe('ImportacaoAlunosService: escopo', () => {
  it('admin da escola e plataforma veem a prévia da turma da escola', async () => {
    const { service } = montar();
    const previa = await service.previa(1, 1, ARQUIVO);
    expect(previa).toMatchObject({
      turma: { id: 1, nome: '5º A' },
      total: 4,
      validas: 2,
      invalidas: 1,
      duplicadas: 1,
    });
    await expect(service.previa(9, 2, ARQUIVO)).resolves.toMatchObject({
      turma: { id: 2 },
      validas: 3,
    });
  });

  it('admin de outra escola recebe 404 (sem revelar a turma)', async () => {
    const { service, dataSource } = montar();
    await expect(service.previa(2, 1, ARQUIVO)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      service.confirmar(2, 1, ARQUIVO, 'a'.repeat(64)),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('professor só importa na turma em que leciona', async () => {
    const { service } = montar();
    await expect(service.previa(5, 1, ARQUIVO)).resolves.toMatchObject({
      validas: 2,
    });
    await expect(service.previa(6, 1, ARQUIVO)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.previa(5, 2, ARQUIVO)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('aluno não importa; turma arquivada e escola de teste recusam', async () => {
    const { service } = montar();
    await expect(service.previa(7, 1, ARQUIVO)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.previa(1, 4, ARQUIVO)).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(service.previa(9, 3, ARQUIVO)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('ImportacaoAlunosService: aviso de nome já na escola', () => {
  it('avisa sem bloquear quando o nome existe em outra turma da mesma escola', async () => {
    const { service } = montar();
    const previa = await service.previa(1, 1, ARQUIVO);
    expect(previa).toMatchObject({ validas: 2, ja_na_escola: 1 });
    const carla = previa.linhas.find((l) => l.nome === 'Carla Dias')!;
    expect(carla.situacao).toBe('valida');
    expect(carla.avisos).toEqual([AVISO_JA_NA_ESCOLA]);
    // Ana Souza só existe em outra escola: nenhum aviso, nenhum dado de fora.
    const ana = previa.linhas.find((l) => l.nome === 'Ana Souza')!;
    expect(ana.avisos).toBeUndefined();
    expect(JSON.stringify(previa)).not.toMatch(/carla {2}DIAS|"id":5[12]/);
  });

  it('cada escola só compara com os próprios alunos', async () => {
    const { service } = montar();
    const previa = await service.previa(9, 2, ARQUIVO);
    expect(previa.ja_na_escola).toBe(1);
    const avisadas = previa.linhas.filter((l) => l.avisos?.length);
    expect(avisadas.map((l) => l.nome)).toEqual(['Ana Souza']);
  });

  it('o aviso não muda a assinatura nem impede a criação', async () => {
    const { service } = montar();
    const { assinatura } = await service.previa(1, 1, ARQUIVO);
    await expect(
      service.confirmar(1, 1, ARQUIVO, assinatura),
    ).resolves.toMatchObject({ criados: 2 });
  });
});

describe('ImportacaoAlunosService: confirmação', () => {
  it('cria contas sem e-mail com código, link de primeiro acesso e vínculo na turma', async () => {
    const { service, contas, vinculos, audit } = montar();
    const { assinatura } = await service.previa(1, 1, ARQUIVO);
    const resultado = await service.confirmar(1, 1, ARQUIVO, assinatura);
    expect(resultado).toMatchObject({ criados: 2, ignoradas: 2 });
    const [ana, carla] = resultado.acessos;
    expect(ana).toMatchObject({ nome: 'Ana Souza', apelido: 'Aninha' });
    expect(ana.login_code).toMatch(/^SP-[A-F0-9]{16}$/);
    expect(ana.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const salva = contas.find((c) => c.id === ana.id)!;
    expect(salva).toMatchObject({
      email: null,
      phone: null,
      username: null,
      role: Role.USER,
      empresa_id: 10,
      nickname: 'Aninha',
      nickname_onboarding_pending: false,
      birth_date: '2015-03-20',
      consentimento_status: 'pendente',
      password_reset_token_hash: createHash('sha256')
        .update(ana.token)
        .digest('hex'),
    });
    // Sem bcrypt por conta: valor que não é hash e que o login recusa.
    expect(salva.password).toMatch(/^![A-Za-z0-9_-]{32}$/);
    expect(senhaUtilizavel(salva.password)).toBe(false);
    expect(contas.find((c) => c.id === carla.id)).toMatchObject({
      consentimento_status: 'nao_exigido',
      nickname_onboarding_pending: true,
    });
    expect(vinculos).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ usuario_id: ana.id, turma_id: 1 }),
        expect.objectContaining({ usuario_id: carla.id, turma_id: 1 }),
      ]),
    );
    const [evento] = audit.registrar.mock.calls[0] as [Record<string, unknown>];
    expect(evento).toMatchObject({
      acao: 'turma.alunos_importados',
      alvoId: 1,
      empresaId: 10,
      detalhes: { usuario_ids: [ana.id, carla.id], criados: 2, ignoradas: 2 },
    });
    expect(JSON.stringify(evento)).not.toMatch(/Ana|Carla|Aninha/);
  });

  it('reenvio da mesma confirmação não cria nada de novo', async () => {
    const { service, contas } = montar();
    const { assinatura } = await service.previa(1, 1, ARQUIVO);
    await service.confirmar(1, 1, ARQUIVO, assinatura);
    const total = contas.length;
    await expect(
      service.confirmar(1, 1, ARQUIVO, assinatura),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(contas).toHaveLength(total);
  });

  it('assinatura de outra prévia ou de outra turma é recusada', async () => {
    const { service, contas } = montar();
    const total = contas.length;
    const { assinatura } = await service.previa(9, 2, ARQUIVO);
    await expect(
      service.confirmar(9, 1, ARQUIVO, assinatura),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.confirmar(1, 1, `${ARQUIVO}\nDavi Melo;;`, assinatura),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(contas).toHaveLength(total);
  });

  it('na transação a turma é travada antes de qualquer leitura e os nomes são lidos com trava', async () => {
    const { service, leituras } = montar();
    const { assinatura } = await service.previa(5, 1, ARQUIVO);
    leituras.length = 0;
    await service.confirmar(5, 1, ARQUIVO, assinatura);
    const naTransacao = leituras.slice(leituras.indexOf('<transação>') + 1);
    // REPEATABLE READ fixa o snapshot na primeira leitura comum: a trava vem antes.
    expect(naTransacao[0]).toBe('Turma:pessimistic_write');
    expect(naTransacao).toContain('TurmaAluno.nomes:pessimistic_write');
    expect(naTransacao).not.toContain('TurmaAluno.nomes:sem trava');
    // A leitura de nomes fora da transação (checagem rápida) continua sem trava.
    const antes = leituras.slice(0, leituras.indexOf('<transação>'));
    expect(antes).toContain('TurmaAluno.nomes:sem trava');
  });
});

describe('ImportacaoAlunosService: e-mail do responsável', () => {
  const COM_EMAIL =
    'nome;email_responsavel\nAna Souza;Mae.Ana@Exemplo.com\nDavi Melo;\n';

  it('a prévia mostra o e-mail mascarado; a confirmação cria o responsável pendente', async () => {
    process.env.JWT_SECRET = 'segredo-de-teste';
    const { service, responsaveis, events, audit } = montar();
    const previa = await service.previa(1, 1, COM_EMAIL);
    expect(previa.linhas[0].email_responsavel).toBe('m***@exemplo.com');
    expect(JSON.stringify(previa)).not.toContain('mae.ana@exemplo.com');

    const resultado = await service.confirmar(
      1,
      1,
      COM_EMAIL,
      previa.assinatura,
    );
    expect(resultado).toMatchObject({ criados: 2, responsaveis: 1 });
    // Folha de acesso vai para o aluno: nunca leva o e-mail do responsável.
    expect(JSON.stringify(resultado)).not.toMatch(
      /exemplo\.com|responsavelIds/,
    );
    expect(responsaveis).toEqual([
      expect.objectContaining({
        aluno_id: resultado.acessos[0].id,
        empresa_id: 10,
        email: 'mae.ana@exemplo.com',
        status: 'pendente',
        confirmacao_enviada_em: null,
        criado_por: 1,
      }),
    ]);
    expect(responsaveis[0].descadastro_token_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(events.emit).toHaveBeenCalledWith(EVENTO_RESPONSAVEIS_CADASTRADOS, {
      ids: [responsaveis[0].id],
    });
    const detalhes = (
      audit.registrar.mock.calls[0] as [{ detalhes: unknown }]
    )[0].detalhes;
    expect(JSON.stringify(detalhes)).not.toContain('exemplo.com');
  });

  it('sem e-mail na planilha, nenhum responsável e nenhum evento', async () => {
    const { service, responsaveis, events } = montar();
    const { assinatura } = await service.previa(1, 1, ARQUIVO);
    await service.confirmar(1, 1, ARQUIVO, assinatura);
    expect(responsaveis).toEqual([]);
    expect(events.emit).not.toHaveBeenCalled();
  });
});
