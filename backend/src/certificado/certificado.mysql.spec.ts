import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  Massa,
  semear,
  turmaIntegration,
} from '../../test/fixtures/turma-fixture';
import { Empresa } from '../empresa/empresa.entity';
import { Usuario } from '../usuario/usuario.entity';
import { Modulo } from '../conteudo/modulo/modulo.entity';
import { Aula } from '../conteudo/aula/aula.entity';
import { UsuarioAula } from '../conteudo/usuario-aula/usuario-aula.entity';
import { Convite } from '../admin/entities/convite.entity';
import { AdminAuditEvent } from '../admin/entities/admin-audit-event.entity';
import { AdminAuditService } from '../admin/admin-audit.service';
import { Turma } from '../turma/entities/turma.entity';
import { TurmaProfessor } from '../turma/entities/turma-professor.entity';
import { TurmaAluno } from '../turma/entities/turma-aluno.entity';
import { TurmaModulo } from '../turma/entities/turma-modulo.entity';
import { TurmaAulaAbertura } from '../turma/entities/turma-aula-abertura.entity';
import { ConviteTurma } from '../turma/entities/convite-turma.entity';
import { TurmaAcessoService } from '../turma/turma-acesso.service';
import { CreateTurmas1793577600000 } from '../database/migrations/1793577600000-create-turmas';
import { ArcadeNivelAdaptativo1795651200000 } from '../database/migrations/1795651200000-arcade-nivel-adaptativo';
import { CreateCertificado1795219200000 } from '../database/migrations/1795219200000-create-certificado';
import { Certificado } from './certificado.entity';
import { CertificadoService } from './certificado.service';
import { FORMATO_CODIGO } from './certificado-codigo';

/**
 * Banco próprio (`certificado_fixture`) e usuário próprio no MySQL descartável,
 * para rodar ao lado dos specs de turma sem disputar o schema `turma_fixture`.
 * Opt-in: RUN_TURMA_INTEGRATION=1 e TURMA_MYSQL_PORT; credenciais por
 * CERTIFICADO_MYSQL_USER/CERTIFICADO_MYSQL_PASSWORD (padrão: root e a senha da
 * fixture de turmas).
 */
async function certificadoFixture() {
  const port = Number(process.env.TURMA_MYSQL_PORT);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error('Informe TURMA_MYSQL_PORT do container descartável');
  const source = await new DataSource({
    type: 'mysql',
    host: '127.0.0.1',
    port,
    username: process.env.CERTIFICADO_MYSQL_USER || 'root',
    password: process.env.CERTIFICADO_MYSQL_PASSWORD || 'turma-fixture-only',
    database: 'certificado_fixture',
    entities: [
      Empresa,
      Usuario,
      Modulo,
      Aula,
      UsuarioAula,
      Convite,
      AdminAuditEvent,
      Turma,
      TurmaProfessor,
      TurmaAluno,
      TurmaModulo,
      TurmaAulaAbertura,
      ConviteTurma,
      Certificado,
    ],
    timezone: '-03:00',
    synchronize: true,
    dropSchema: true,
    logging: false,
    poolSize: 10,
  }).initialize();
  const runner = source.createQueryRunner();
  try {
    await new CreateTurmas1793577600000().up(runner);
    await new ArcadeNivelAdaptativo1795651200000().up(runner);
    await new CreateCertificado1795219200000().up(runner);
  } finally {
    await runner.release();
  }
  return source;
}

turmaIntegration('Certificado — integração em MySQL descartável', () => {
  let source: DataSource;
  let massa: Massa;
  let service: CertificadoService;
  const events = { emit: jest.fn() };

  async function concluir(usuarioId: number, aulas: Aula[]) {
    const agora = new Date('2026-11-20T10:00:00-03:00');
    await source.getRepository(UsuarioAula).save(
      aulas.map((aula, i) => ({
        usuario_id: usuarioId,
        aula_id: aula.id,
        completed: true,
        completed_at: new Date(agora.getTime() + i * 60_000),
        progress_percent: 100,
      })),
    );
  }

  beforeAll(async () => {
    source = await certificadoFixture();
    massa = await semear(source);
    service = new CertificadoService(
      source,
      new TurmaAcessoService(source),
      new AdminAuditService(source),
      events as never,
    );
    const turma = await source
      .getRepository(Turma)
      .save({ empresa_id: massa.escolaA.id, nome: '7º A', ano_letivo: 2026 });
    await source.getRepository(TurmaAluno).save([
      {
        usuario_id: massa.alunoA1.id,
        turma_id: turma.id,
        entrou_em: new Date(),
      },
    ]);
    await source
      .getRepository(TurmaProfessor)
      .save({ turma_id: turma.id, usuario_id: massa.profA.id });
  }, 60_000);

  afterAll(async () => {
    await source?.destroy();
  });

  const aulasDe = (modulo: Modulo) =>
    massa.aulas.filter((aula) => aula.modulo_id === modulo.id);

  it('migration desce e sobe de novo sem tocar outras tabelas', async () => {
    const runner = source.createQueryRunner();
    try {
      await new CreateCertificado1795219200000().down(runner);
      expect(await runner.hasTable('certificado')).toBe(false);
      expect(await runner.hasTable('usuario')).toBe(true);
      await new CreateCertificado1795219200000().up(runner);
      await new CreateCertificado1795219200000().up(runner);
      expect(await runner.hasTable('certificado')).toBe(true);
    } finally {
      await runner.release();
    }
  });

  it('módulo incompleto não emite; completo emite um só, mesmo em paralelo', async () => {
    const [primeira, segunda] = aulasDe(massa.m1);
    await concluir(massa.alunoA1.id, [primeira]);
    expect(await service.emitirPendentes(massa.alunoA1.id)).toEqual([]);

    await concluir(massa.alunoA1.id, [segunda]);
    const resultados = await Promise.all(
      Array.from({ length: 5 }, () =>
        service.emitirPendentes(massa.alunoA1.id, massa.m1.id),
      ),
    );
    expect(resultados.flat()).toHaveLength(1);
    const linhas = await source
      .getRepository(Certificado)
      .findBy({ usuario_id: massa.alunoA1.id });
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({
      modulo_id: massa.m1.id,
      nome_aluno: 'Aluno A1',
      turma_nome: '7º A',
      escola_nome: 'Escola A',
      modulo_titulo: 'Senhas',
    });
    expect(linhas[0].codigo).toMatch(FORMATO_CODIGO);
    expect(events.emit).toHaveBeenCalledTimes(1);
  });

  it('índice único barra o segundo certificado do mesmo aluno e módulo', async () => {
    await expect(
      source.getRepository(Certificado).insert({
        usuario_id: massa.alunoA1.id,
        modulo_id: massa.m1.id,
        codigo: 'SP-22222-22222',
        nome_aluno: 'x',
        modulo_titulo: 'x',
        concluido_em: new Date(),
        emitido_em: new Date(),
      }),
    ).rejects.toThrow(/Duplicate/);
  });

  it('nome trocado depois não muda o certificado já emitido', async () => {
    await source
      .getRepository(Usuario)
      .update(massa.alunoA1.id, { name: 'Outro Nome' });
    const [certificado] = await service.meus(massa.alunoA1.id);
    expect(certificado.nome_aluno).toBe('Aluno A1');
    await source
      .getRepository(Usuario)
      .update(massa.alunoA1.id, { name: 'Aluno A1' });
  });

  it('escopo: professor da turma e admin da escola abrem; outra escola recebe 404', async () => {
    const [certificado] = await service.meus(massa.alunoA1.id);
    await expect(
      service.abrirNaGestao(massa.profA.id, certificado.id),
    ).resolves.toMatchObject({ id: certificado.id });
    await expect(
      service.abrirNaGestao(massa.adminA.id, certificado.id),
    ).resolves.toMatchObject({ id: certificado.id });
    await expect(
      service.abrirNaGestao(massa.profB.id, certificado.id),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.doAluno(massa.profB.id, massa.alunoA1.id),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.meu(massa.alunoA2.id, certificado.id)).rejects.toThrow(
      'Certificado não encontrado',
    );
  });

  it('verificação pública traz só as iniciais', async () => {
    const [certificado] = await service.meus(massa.alunoA1.id);
    const publico = await service.verificar(certificado.codigo);
    expect(publico).toEqual({
      codigo: certificado.codigo,
      situacao: 'valido',
      modulo: 'Senhas',
      escola: 'Escola A',
      concluido_em: '2026-11-20',
      iniciais: 'A. A.',
    });
  });

  it('excluir a conta apaga os certificados (ON DELETE CASCADE)', async () => {
    const aluno = massa.alunoA2;
    await concluir(aluno.id, aulasDe(massa.m2));
    expect(await service.emitirPendentes(aluno.id)).toHaveLength(1);
    await source.getRepository(UsuarioAula).delete({ usuario_id: aluno.id });
    await source.getRepository(Usuario).delete(aluno.id);
    expect(
      await source.getRepository(Certificado).countBy({ usuario_id: aluno.id }),
    ).toBe(0);
  });
});
