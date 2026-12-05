import { ConflictException, NotFoundException } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import {
  Massa,
  semear,
  turmaFixture,
  turmaIntegration,
} from '../../test/fixtures/turma-fixture';
import { Usuario } from '../usuario/usuario.entity';
import { AdminAuditService } from '../admin/admin-audit.service';
import { AdminAuditEvent } from '../admin/entities/admin-audit-event.entity';
import { TurmaAluno } from './entities/turma-aluno.entity';
import { TurmaProfessor } from './entities/turma-professor.entity';
import { TurmaService } from './turma.service';
import { TurmaAcessoService } from './turma-acesso.service';
import { ImportacaoAlunosService } from './importacao-alunos.service';

jest.mock('../dashboard/ranking-history', () => ({
  ensurePendingRankingSeasonsClosed: jest.fn().mockResolvedValue(undefined),
}));

const ARQUIVO = [
  'nome;apelido;data_nascimento',
  'Lia Prado;Lia;10/05/2016',
  'Rui Costa;;',
  'Rui  Costa;;',
  '=HYPERLINK("x");;',
].join('\r\n');

turmaIntegration('Importação de alunos por planilha (MySQL)', () => {
  let source: DataSource;
  let massa: Massa;
  let turmas: TurmaService;
  let importacao: ImportacaoAlunosService;

  beforeAll(async () => {
    ({ source } = await turmaFixture());
    massa = await semear(source);
    const audit = new AdminAuditService(source);
    turmas = new TurmaService(source, audit);
    importacao = new ImportacaoAlunosService(
      source,
      new TurmaAcessoService(source),
      audit,
    );
  }, 60_000);

  afterAll(async () => {
    await source?.destroy();
  });

  const novaTurma = async (nome: string, empresaId = massa.escolaA.id) =>
    turmas.criar(massa.adminA.id, empresaId, { nome, ano_letivo: 2026 });

  it('admin e professor de outra escola não enxergam a turma', async () => {
    const turma = await novaTurma('Importa escopo');
    await expect(
      importacao.previa(massa.profB.id, turma.id, ARQUIVO),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      importacao.previa(massa.profA.id, turma.id, ARQUIVO),
    ).rejects.toBeInstanceOf(NotFoundException);
    await source
      .getRepository(TurmaProfessor)
      .insert({ turma_id: turma.id, usuario_id: massa.profA.id });
    await expect(
      importacao.previa(massa.profA.id, turma.id, ARQUIVO),
    ).resolves.toMatchObject({ validas: 2, duplicadas: 1, invalidas: 1 });
  });

  it('cria as contas na turma em transação e audita só ids e contagem', async () => {
    const turma = await novaTurma('Importa cria');
    const { assinatura } = await importacao.previa(
      massa.adminA.id,
      turma.id,
      ARQUIVO,
    );
    const resultado = await importacao.confirmar(
      massa.adminA.id,
      turma.id,
      ARQUIVO,
      assinatura,
    );
    expect(resultado).toMatchObject({ criados: 2, ignoradas: 2 });
    const ids = resultado.acessos.map((acesso) => acesso.id);
    const contas = await source.getRepository(Usuario).findBy({ id: In(ids) });
    for (const conta of contas) {
      expect(conta).toMatchObject({
        email: null,
        phone: null,
        empresa_id: massa.escolaA.id,
        role: 'user',
        active: true,
      });
      expect(conta.login_code).toMatch(/^SP-[A-F0-9]{16}$/);
      expect(conta.password_reset_expires_at!.getTime()).toBeGreaterThan(
        Date.now() + 13 * 86400000,
      );
    }
    const vinculos = await source
      .getRepository(TurmaAluno)
      .findBy({ turma_id: turma.id });
    expect(vinculos.map((v) => v.usuario_id).sort()).toEqual([...ids].sort());
    const evento = await source.getRepository(AdminAuditEvent).findOneByOrFail({
      acao: 'turma.alunos_importados',
      alvo_id: turma.id,
    });
    expect(evento.detalhes).toEqual({
      usuario_ids: ids,
      criados: 2,
      ignoradas: 2,
    });
  });

  it('duplo clique: só uma confirmação cria, a outra recebe 409', async () => {
    const turma = await novaTurma('Importa duplo');
    const { assinatura } = await importacao.previa(
      massa.adminA.id,
      turma.id,
      ARQUIVO,
    );
    const resultados = await Promise.allSettled([
      importacao.confirmar(massa.adminA.id, turma.id, ARQUIVO, assinatura),
      importacao.confirmar(massa.adminA.id, turma.id, ARQUIVO, assinatura),
    ]);
    expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const recusada = resultados.find((r) => r.status === 'rejected');
    expect(recusada?.reason).toBeInstanceOf(ConflictException);
    expect(
      await source.getRepository(TurmaAluno).countBy({ turma_id: turma.id }),
    ).toBe(2);
  });
});
