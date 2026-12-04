import { DataSource } from 'typeorm';
import { Role } from '../../auth/roles.enum';
import { Usuario } from '../../usuario/usuario.entity';
import { UsuarioAula } from '../../conteudo/usuario-aula/usuario-aula.entity';
import { Turma } from '../../turma/entities/turma.entity';
import { TurmaAluno } from '../../turma/entities/turma-aluno.entity';
import {
  turmaFixture,
  turmaIntegration,
  semear,
  type Massa,
} from '../../../test/fixtures/turma-fixture';
import { AdminPainelService } from './admin-painel.service';

const DIA = 24 * 60 * 60 * 1000;
const atras = (dias: number) => new Date(Date.now() - dias * DIA);

turmaIntegration('AdminPainelService (MySQL)', () => {
  let source: DataSource;
  let massa: Massa;
  let service: AdminPainelService;
  let semTurma: Usuario;
  let turmaId: number;

  beforeAll(async () => {
    ({ source } = await turmaFixture());
    massa = await semear(source);
    service = new AdminPainelService(source);
    // Tabelas fora do fixture de turmas, só com as colunas lidas pelo painel.
    await source.query(`CREATE TABLE activity_completion (
      id varchar(36) PRIMARY KEY, usuario_id int NOT NULL, activity_type varchar(16) NOT NULL,
      activity_id int NOT NULL, xp int NOT NULL DEFAULT 0, created_at datetime(6) NOT NULL)`);
    await source.query(
      `CREATE TABLE arcade_game (id int AUTO_INCREMENT PRIMARY KEY, slug varchar(40), title varchar(120))`,
    );
    await source.query(`CREATE TABLE arcade_run (
      id int AUTO_INCREMENT PRIMARY KEY, usuario_id int, slug varchar(80), completed tinyint,
      submitted_at datetime(6) NULL)`);

    const usuarios = source.getRepository(Usuario);
    semTurma = await usuarios.save({
      name: 'Aluno Novo',
      role: Role.USER,
      empresa_id: massa.escolaA.id,
      password: 'x',
      active: true,
    });
    await usuarios.save({
      name: 'Aluno Bloqueado',
      role: Role.USER,
      empresa_id: massa.escolaA.id,
      password: 'x',
      active: false,
    });

    const turma = await source
      .getRepository(Turma)
      .save({ empresa_id: massa.escolaA.id, nome: '5º A', ano_letivo: 2026 });
    turmaId = turma.id;
    await source.getRepository(TurmaAluno).save([
      {
        usuario_id: massa.alunoA1.id,
        turma_id: turma.id,
        entrou_em: new Date(),
      },
      {
        usuario_id: massa.alunoA2.id,
        turma_id: turma.id,
        entrou_em: new Date(),
      },
    ]);

    const [a1, a2, a3] = massa.aulas;
    await source.getRepository(UsuarioAula).save([
      {
        usuario_id: massa.alunoA1.id,
        aula_id: a1.id,
        completed: true,
        completed_at: atras(0.01),
      },
      {
        usuario_id: massa.alunoA1.id,
        aula_id: a2.id,
        completed: true,
        completed_at: atras(0.01),
      },
      {
        usuario_id: massa.alunoA2.id,
        aula_id: a1.id,
        completed: true,
        completed_at: atras(3),
      },
      {
        usuario_id: massa.alunoB1.id,
        aula_id: a3.id,
        completed: true,
        completed_at: atras(0.01),
      },
    ]);
    const ac = (
      id: string,
      usuario: Usuario,
      tipo: string,
      xp: number,
      quando: Date,
    ) =>
      source.query(
        'INSERT INTO activity_completion VALUES (?, ?, ?, 1, ?, ?)',
        [id, usuario.id, tipo, xp, quando],
      );
    await ac('1', massa.alunoA1, 'challenge', 10, atras(0.01));
    await ac('2', massa.alunoA1, 'arcade', 5, atras(0.01));
    await ac('3', massa.alunoA2, 'checkin', 2, atras(0.01));
    await ac('4', massa.alunoA2, 'challenge', 10, atras(10));
    await ac('5', massa.alunoB1, 'challenge', 99, atras(0.01));
    await source.query(
      `INSERT INTO arcade_game (slug, title) VALUES ('quiz', 'Quiz Relâmpago')`,
    );
    await source.query(
      'INSERT INTO arcade_run (usuario_id, slug, completed, submitted_at) VALUES (?, ?, 1, ?), (?, ?, 1, ?)',
      [
        massa.alunoA1.id,
        'quiz',
        atras(0.01),
        massa.alunoB1.id,
        'quiz',
        atras(0.01),
      ],
    );
  }, 60_000);

  afterAll(async () => {
    await source?.destroy();
  });

  it('resume a instituição sem misturar outras escolas', async () => {
    const painel = await service.painelDaEmpresa(massa.escolaA.id, 7);

    expect(painel.alunosComAcesso).toBe(3);
    expect(painel.kpis.alunosAtivos).toEqual({ atual: 2, anterior: 1 });
    expect(painel.kpis.aulas).toEqual({ atual: 3, anterior: 0 });
    expect(painel.kpis.missoes).toEqual({ atual: 1, anterior: 1 });
    expect(painel.kpis.partidas).toEqual({ atual: 1, anterior: 0 });
    expect(painel.kpis.xp).toEqual({ atual: 17, anterior: 10 });
    expect(painel.serie).toHaveLength(7);
    expect(painel.serie.reduce((s, d) => s + d.aulas, 0)).toBe(3);
    expect(painel.engajamento).toEqual({
      semana: 2,
      mes: 0,
      parados: 0,
      nunca: 1,
    });
    expect(
      painel.modulos.map((m) => [m.titulo, m.iniciaram, m.concluiram]),
    ).toEqual([
      ['Senhas', 2, 1],
      ['Golpes', 0, 0],
    ]);
    expect(painel.turmas).toEqual([
      {
        id: turmaId,
        nome: '5º A',
        anoLetivo: 2026,
        alunos: 2,
        ativos: 2,
        aulas: 3,
      },
    ]);
    expect(painel.alunosSemTurma).toBe(1);
    expect(painel.atencao).toEqual([
      {
        id: semTurma.id,
        nome: 'Aluno Novo',
        turma: null,
        ultimaAtividade: null,
      },
    ]);
    expect(painel.destaques[0]).toEqual({
      id: massa.alunoA1.id,
      nome: 'Aluno A1',
      xp: 15,
    });
    expect(painel.jogos).toEqual([
      { slug: 'quiz', titulo: 'Quiz Relâmpago', partidas: 1, alunos: 1 },
    ]);
    expect(painel.instituicoes).toBeNull();
  });

  it('consolida a plataforma e ordena as instituições por alunos ativos', async () => {
    const painel = await service.painelDaPlataforma(30);

    expect(painel.serie).toHaveLength(30);
    expect(painel.kpis.alunosAtivos.atual).toBe(3);
    expect(painel.turmas).toBeNull();
    expect(
      painel.instituicoes?.map((e) => [e.nome, e.alunos, e.ativos]),
    ).toEqual([
      ['Escola A', 3, 2],
      ['Escola B', 1, 1],
    ]);
  });

  it('recusa empresa inexistente', async () => {
    await expect(service.painelDaEmpresa(999_999, 7)).rejects.toThrow(
      'Empresa não encontrada',
    );
  });
});
