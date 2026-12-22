import { ExecutionContext } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Role } from '../../../auth/roles.enum';
import { RolesGuard } from '../../../auth/roles.guard';
import { CsrfGuard } from '../../../auth/csrf.guard';
import { Aula } from '../../../conteudo/aula/aula.entity';
import { UsuarioAula } from '../../../conteudo/usuario-aula/usuario-aula.entity';
import { Turma } from '../../../turma/entities/turma.entity';
import { TurmaProfessor } from '../../../turma/entities/turma-professor.entity';
import { TurmaTarefa } from '../../../turma/tarefas/turma-tarefa.entity';
import { TurmaAcessoService } from '../../../turma/turma-acesso.service';
import { Usuario } from '../../../usuario/usuario.entity';
import { AdminAuditService } from '../../admin-audit.service';
import { ExportacaoEscolarController } from './exportacao-escolar.controller';
import { ExportacaoEscolarService } from './exportacao-escolar.service';

/**
 * Teste HTTP em memória com o controller, o service e o escopo de turma reais;
 * só o banco é falso. A identidade vem de uma fixture (JWT/CSRF têm testes próprios).
 */
const USUARIOS: Array<{
  id: number;
  role: Role;
  empresa_id: number | null;
  active: boolean;
}> = [
  { id: 1, role: Role.ADMIN, empresa_id: 10, active: true },
  { id: 2, role: Role.COORDINATOR, empresa_id: 10, active: true },
  { id: 3, role: Role.USER, empresa_id: 10, active: true },
  { id: 4, role: Role.SUPPORT, empresa_id: null, active: true },
  { id: 5, role: Role.TEACHER, empresa_id: 10, active: true },
  { id: 6, role: Role.TEACHER, empresa_id: 10, active: true },
  { id: 8, role: Role.ADMIN, empresa_id: 20, active: true },
  { id: 9, role: Role.PLATFORM_ADMIN, empresa_id: null, active: true },
];
/** Turma 7 da escola 10, com o professor 5; o 6 é professor de outra turma. */
const TURMAS = [
  { id: 7, empresa_id: 10, nome: 'Turma da Ana', ativa: true },
  { id: 70, empresa_id: 10, nome: '5º B', ativa: true },
];
const PROFESSORES = [
  { turma_id: 7, usuario_id: 5 },
  { turma_id: 70, usuario_id: 6 },
];

const ALUNOS = [
  { id: 31, name: 'Ana Souza', nickname: 'Aninha', login_code: 'SP-ANA001' },
  { id: 32, name: '+Bruno Lima', nickname: 'Bru', login_code: null },
];
const AULAS = [
  { id: 100, title: 'Senhas fortes' },
  { id: 101, title: '=Golpes' },
];
const PRAZO = new Date('2026-12-03T21:00:00Z');
const TAREFA = {
  id: 50,
  turma_id: 7,
  tipo: 'aula',
  aula_id: 100,
  game_key: null,
  titulo: null,
  comeca_em: new Date('2026-12-01T12:00:00Z'),
  prazo: PRAZO,
  status: 'aberta',
} as unknown as TurmaTarefa;

function bancoFalso() {
  const consultas: string[] = [];
  const query = jest.fn((sql: string) => {
    consultas.push(sql);
    if (sql.includes('login_code')) return Promise.resolve(ALUNOS);
    if (sql.includes('FROM turma_modulo')) return Promise.resolve(AULAS);
    if (sql.includes("'lesson_quiz'"))
      return Promise.resolve([
        { usuario_id: 31, aula_id: 100, nota: '80' },
        { usuario_id: 32, aula_id: 101, nota: '45' },
      ]);
    if (sql.includes('DATE_FORMAT'))
      return Promise.resolve([
        { usuario_id: 31, dia: '2026-12-01' },
        { usuario_id: 31, dia: '2026-12-02' },
      ]);
    if (sql.includes('SUM(xp)'))
      return Promise.resolve([{ usuario_id: 31, n: '120' }]);
    if (sql.includes('FROM arcade_run'))
      return Promise.resolve([{ usuario_id: 31, n: 4 }]);
    if (sql.includes('FROM usuario_aula'))
      return Promise.resolve([{ usuario_id: 31, n: 2 }]);
    return Promise.resolve([]);
  });
  const repos = new Map<unknown, unknown>([
    [
      Usuario,
      {
        findOne: ({ where }: { where: { id: number } }) =>
          Promise.resolve(USUARIOS.find((u) => u.id === where.id) ?? null),
      },
    ],
    [
      Turma,
      {
        findOne: ({ where }: { where: { id: number } }) =>
          Promise.resolve(TURMAS.find((t) => t.id === where.id) ?? null),
      },
    ],
    [
      TurmaProfessor,
      {
        exists: ({
          where,
        }: {
          where: { turma_id: number; usuario_id: number };
        }) =>
          Promise.resolve(
            PROFESSORES.some(
              (p) =>
                p.turma_id === where.turma_id &&
                p.usuario_id === where.usuario_id,
            ),
          ),
      },
    ],
    [TurmaTarefa, { find: () => Promise.resolve([TAREFA]) }],
    [
      Aula,
      { find: () => Promise.resolve([{ id: 100, title: 'Senhas fortes' }]) },
    ],
    [
      UsuarioAula,
      {
        // Ana fez depois do prazo; Bruno não fez.
        find: () =>
          Promise.resolve([
            {
              usuario_id: 31,
              aula_id: 100,
              completed_at: new Date('2026-12-04T12:00:00Z'),
            },
          ]),
      },
    ],
  ]);
  const manager = { getRepository: (entity: unknown) => repos.get(entity) };
  return { dataSource: { manager, query }, consultas, query };
}

describe('HTTP — exportação escolar da turma', () => {
  let app: NestFastifyApplication;
  let banco: ReturnType<typeof bancoFalso>;
  const auditoria = { registrar: jest.fn().mockResolvedValue(undefined) };

  beforeAll(() => {
    // Só o relógio (`Date`) é falso; timers e microtarefas seguem reais para o Fastify.
    jest.useFakeTimers({
      now: new Date('2026-12-07T13:00:00Z'),
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
  });
  afterAll(() => jest.useRealTimers());

  beforeEach(async () => {
    jest.clearAllMocks();
    banco = bancoFalso();
    const module = await Test.createTestingModule({
      controllers: [ExportacaoEscolarController],
      providers: [
        ExportacaoEscolarService,
        { provide: 'DATA_SOURCE', useValue: banco.dataSource },
        {
          provide: TurmaAcessoService,
          useFactory: () => new TurmaAcessoService(banco.dataSource as never),
        },
        { provide: AdminAuditService, useValue: auditoria },
        {
          provide: APP_GUARD,
          useValue: {
            canActivate(context: ExecutionContext) {
              const request = context.switchToHttp().getRequest<{
                user?: unknown;
                headers: Record<string, string>;
              }>();
              const id = Number(request.headers['x-fixture-user']);
              const usuario = USUARIOS.find((u) => u.id === id);
              request.user = usuario
                ? { userId: usuario.id, role: usuario.role }
                : undefined;
              return !!request.user;
            },
          },
        },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_GUARD, useClass: CsrfGuard },
      ],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterEach(async () => {
    await app.close();
  });

  const baixar = (url: string, usuario: number) =>
    app.inject({
      method: 'GET',
      url,
      headers: {
        origin: 'http://localhost:5173',
        'x-fixture-user': String(usuario),
      },
    });

  it('Classroom: CSV com vírgula, sem BOM, notas de aula e tarefa, nome de arquivo sem dados pessoais', async () => {
    const resposta = await baixar('/turmas/7/exportar/classroom', 5);
    expect(resposta.statusCode).toBe(200);
    expect(resposta.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(resposta.headers['content-disposition']).toBe(
      'attachment; filename="turma-7-notas-classroom-2026-12-01-a-2026-12-07.csv"',
    );
    expect(resposta.headers['cache-control']).toBe('no-store');
    expect(resposta.body.split('\r\n')).toEqual([
      'Last Name,First Name,Email Address,Aula: Senhas fortes,Aula: =Golpes,Tarefa: Senhas fortes',
      'Souza,Ana,SP-ANA001,80,,70',
      "Lima,'+Bruno,'+Bruno Lima (Bru),,45,",
      '',
    ]);
    expect(auditoria.registrar).toHaveBeenCalledWith({
      empresaId: 10,
      atorId: 5,
      acao: 'relatorio.exportado',
      alvoTipo: 'relatorio',
      detalhes: {
        tipo: 'turma:7:classroom',
        linhas: 2,
        dados_pessoais: true,
        formato: 'csv',
        periodo: { de: '2026-12-01', ate: '2026-12-07' },
      },
    });
  });

  it('Moodle: vírgula por padrão e ponto e vírgula a pedido', async () => {
    const virgula = await baixar('/turmas/7/exportar/moodle', 1);
    expect(virgula.statusCode).toBe(200);
    expect(virgula.body.split('\r\n')[0]).toBe(
      'Identificador,Nome completo,Aula: Senhas fortes,Aula: =Golpes,Tarefa: Senhas fortes',
    );
    const ponto = await baixar(
      '/turmas/7/exportar/moodle?separador=ponto-e-virgula&periodo=30d',
      1,
    );
    expect(ponto.statusCode).toBe(200);
    expect(ponto.body.split('\r\n')[1]).toBe('SP-ANA001;Ana Souza;80;;70');
    expect(ponto.headers['content-disposition']).toContain(
      'turma-7-notas-moodle-2026-11-08-a-2026-12-07.csv',
    );
  });

  it('Frequência: BOM, ponto e vírgula, dias por mês e totais', async () => {
    const resposta = await baixar(
      '/turmas/7/exportar/frequencia?agrupar=mes&periodo=personalizado&de=2026-11-01&ate=2026-12-07',
      2,
    );
    expect(resposta.statusCode).toBe(200);
    const [cabecalho, ana, bruno] = resposta.body
      .replace('﻿', '')
      .split('\r\n');
    expect(resposta.body.startsWith('﻿')).toBe(true);
    expect(cabecalho).toBe(
      'Aluno;Identificador;Dias com atividade;Dias ativos nov/2026;Dias ativos dez/2026;Aulas concluídas;Partidas;XP no período',
    );
    expect(ana).toBe('Ana Souza;SP-ANA001;2;0;2;2;4;120');
    expect(bruno).toBe("'+Bruno Lima;'+Bruno Lima (Bru);0;0;0;0;0;0");
    // Nada de leitura com trava (TiDB): só SELECT simples.
    expect(banco.consultas.join(' ')).not.toMatch(
      /FOR SHARE|LOCK IN SHARE MODE|FOR UPDATE/i,
    );
  });

  it('Frequência em PDF: application/pdf, nome .pdf e formato na auditoria', async () => {
    const resposta = await baixar(
      '/turmas/7/exportar/frequencia?formato=pdf&agrupar=mes&periodo=personalizado&de=2026-11-01&ate=2026-12-07',
      2,
    );
    expect(resposta.statusCode).toBe(200);
    expect(resposta.headers['content-type']).toBe('application/pdf');
    expect(resposta.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    expect(resposta.headers['content-disposition']).toContain(
      'turma-7-frequencia-2026-11-01-a-2026-12-07.pdf',
    );
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        detalhes: expect.objectContaining({ formato: 'pdf' }) as unknown,
      }),
    );
  });

  it('plataforma exporta de qualquer escola', async () => {
    expect((await baixar('/turmas/7/exportar/frequencia', 9)).statusCode).toBe(
      200,
    );
  });

  it('suporte e aluno: 403, sem consultar dados nem auditar', async () => {
    for (const usuario of [4, 3]) {
      const resposta = await baixar('/turmas/7/exportar/classroom', usuario);
      expect(resposta.statusCode).toBe(403);
    }
    expect(banco.query).not.toHaveBeenCalled();
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('professor de outra turma e admin de outra escola: 404', async () => {
    for (const usuario of [6, 8]) {
      const resposta = await baixar('/turmas/7/exportar/moodle', usuario);
      expect(resposta.statusCode).toBe(404);
    }
    expect((await baixar('/turmas/999/exportar/moodle', 1)).statusCode).toBe(
      404,
    );
    expect(banco.query).not.toHaveBeenCalled();
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('formato, período e separador inválidos: 400', async () => {
    const urls = [
      '/turmas/7/exportar/xlsx',
      '/turmas/7/exportar/classroom?periodo=ano',
      '/turmas/7/exportar/classroom?periodo=personalizado&de=2025-01-01&ate=2026-12-07',
      '/turmas/7/exportar/classroom?periodo=personalizado&de=2026-12-01&ate=2026-12-31',
      '/turmas/7/exportar/moodle?separador=tab',
      '/turmas/7/exportar/frequencia?agrupar=dia',
      '/turmas/7/exportar/frequencia?formato=docx',
      '/turmas/7/exportar/classroom?formato=pdf',
      '/turmas/7/exportar/moodle?formato=pdf',
      '/turmas/7/exportar/classroom?periodo=personalizado&de=2026-12-01&de=2026-12-02&ate=2026-12-05',
    ];
    for (const url of urls)
      expect([url, (await baixar(url, 1)).statusCode]).toEqual([url, 400]);
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });
});
