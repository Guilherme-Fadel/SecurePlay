import { DataSource } from 'typeorm';
import { Usuario } from '../../usuario/usuario.entity';
import { UsuarioAula } from '../../conteudo/usuario-aula/usuario-aula.entity';
import { AcessoUsuarioService } from '../../usuario/acesso-usuario.service';
import {
  turmaFixture,
  turmaIntegration,
  semear,
  type Massa,
} from '../../../test/fixtures/turma-fixture';
import { UsuarioAtividadeService } from './usuario-atividade.service';

turmaIntegration('Último acesso e atividade do usuário (MySQL)', () => {
  let source: DataSource;
  let massa: Massa;
  let service: UsuarioAtividadeService;
  let acessos: AcessoUsuarioService;

  beforeAll(async () => {
    ({ source } = await turmaFixture());
    massa = await semear(source);
    service = new UsuarioAtividadeService(source);
    acessos = new AcessoUsuarioService(source);
    await source.query(`CREATE TABLE activity_completion (
      id varchar(36) PRIMARY KEY, usuario_id int NOT NULL, activity_type varchar(16) NOT NULL,
      activity_id int NOT NULL, xp int NOT NULL DEFAULT 0, created_at datetime(6) NOT NULL)`);
    await source.query(`CREATE TABLE usuario_stats (id int AUTO_INCREMENT PRIMARY KEY, usuario_id int UNIQUE,
      total_points int DEFAULT 0, current_streak int DEFAULT 0, last_checkin_date date NULL)`);
    await source.query(
      `CREATE TABLE challenge (id int AUTO_INCREMENT PRIMARY KEY, title varchar(150))`,
    );
    await source.query(
      `CREATE TABLE arcade_game (id int AUTO_INCREMENT PRIMARY KEY, slug varchar(40), title varchar(120))`,
    );
    await source.query(
      `CREATE TABLE arcade_run (id int AUTO_INCREMENT PRIMARY KEY, slug varchar(80))`,
    );
    await source.query(
      `INSERT INTO challenge (id, title) VALUES (7, 'Senha forte do dia')`,
    );
    await source.query(
      'INSERT INTO usuario_stats (usuario_id, total_points, current_streak) VALUES (?, 120, 3)',
      [massa.alunoA1.id],
    );
    await source.query(
      "INSERT INTO activity_completion VALUES ('1', ?, 'challenge', 7, 10, NOW(6) - INTERVAL 2 DAY)",
      [massa.alunoA1.id],
    );
    await source.query(
      "INSERT INTO activity_completion VALUES ('2', ?, 'checkin', 1, 2, NOW(6))",
      [massa.alunoA1.id],
    );
    await source.getRepository(UsuarioAula).save({
      usuario_id: massa.alunoA1.id,
      aula_id: massa.aulas[0].id,
      completed: true,
      completed_at: new Date(Date.now() - 5 * 86_400_000),
    });
  }, 60_000);

  afterAll(async () => {
    await source?.destroy();
  });

  it('grava login e uso, sem regravar o uso a cada requisição', async () => {
    await acessos.registrarLogin({ userId: massa.alunoA1.id });
    const depoisDoLogin = await source
      .getRepository(Usuario)
      .findOneByOrFail({ id: massa.alunoA1.id });
    expect(depoisDoLogin.last_login_at).toBeInstanceOf(Date);
    expect(depoisDoLogin.last_seen_at).toBeInstanceOf(Date);

    acessos.registrarUso(massa.alunoA2.id);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const primeiro = await source
      .getRepository(Usuario)
      .findOneByOrFail({ id: massa.alunoA2.id });
    expect(primeiro.last_seen_at).toBeInstanceOf(Date);
    expect(primeiro.last_login_at).toBeNull();
    await source.query('UPDATE usuario SET last_seen_at = NULL WHERE id = ?', [
      massa.alunoA2.id,
    ]);
    acessos.registrarUso(massa.alunoA2.id);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const segundo = await source
      .getRepository(Usuario)
      .findOneByOrFail({ id: massa.alunoA2.id });
    expect(segundo.last_seen_at).toBeNull();
  });

  it('resume a conta da instituição com atividade recente e totais', async () => {
    const resumo = await service.resumoDoUsuario(
      massa.escolaA.id,
      massa.alunoA1.id,
    );
    expect(resumo).toMatchObject({
      xpTotal: 120,
      sequenciaAtual: 3,
      aulasConcluidas: 1,
      missoesConcluidas: 1,
      partidas: 0,
      atividadesUltimos30Dias: 1,
    });
    expect(resumo.ultimoLogin).not.toBeNull();
    expect(resumo.recentes).toEqual([
      expect.objectContaining({
        tipo: 'challenge',
        titulo: 'Senha forte do dia',
        xp: 10,
      }),
    ]);
    expect(new Date(resumo.ultimaAtividade!).getTime()).toBeGreaterThan(
      Date.now() - 3 * 86_400_000,
    );
  });

  it('não expõe contas de outra instituição', async () => {
    await expect(
      service.resumoDoUsuario(massa.escolaB.id, massa.alunoA1.id),
    ).rejects.toThrow('Usuário não encontrado');
    const mapa = await service.acessosDosUsuarios(massa.escolaA.id, [
      massa.alunoA1.id,
      massa.alunoB1.id,
    ]);
    expect(Object.keys(mapa)).toEqual([String(massa.alunoA1.id)]);
  });
});
