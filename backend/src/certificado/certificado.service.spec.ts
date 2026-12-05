import { NotFoundException } from '@nestjs/common';
import { Role } from '../auth/roles.enum';
import { NOTIFICATION_EVENTS } from '../notification/notification-events';
import { TURMA_NAO_ENCONTRADA } from '../turma/turma-acesso.service';
import { CertificadoService } from './certificado.service';
import {
  CERTIFICADO_INDISPONIVEL,
  modulosConcluidos,
} from './certificado-modelo';
import { FORMATO_CODIGO } from './certificado-codigo';
import { bancoFalso, repositorio } from './certificado-banco.fake-spec';

describe('elegibilidade do certificado', () => {
  it('só módulo com aulas ativas e todas concluídas', () => {
    const ultima = new Date('2026-11-20T10:00:00Z');
    expect(
      modulosConcluidos([
        { modulo_id: '1', titulo: 'Senhas', total: '2', feitas: '2', ultima },
        { modulo_id: 2, titulo: 'Golpes', total: 3, feitas: 2, ultima },
        { modulo_id: 3, titulo: 'Vazio', total: 0, feitas: 0, ultima: null },
        { modulo_id: 4, titulo: 'Novo', total: 1, feitas: null, ultima: null },
      ]),
    ).toEqual([{ moduloId: 1, titulo: 'Senhas', concluidoEm: ultima }]);
  });
});

const ALUNA = {
  id: 7,
  name: 'Ana Clara Souza',
  nickname: 'Raio',
  role: Role.USER,
  empresa_id: 3,
  active: true,
  anonimizado_em: null,
};

function montar(
  opcoes: {
    certificados?: Record<string, unknown>[];
    progresso?: Record<string, unknown>[];
    usuarios?: Record<string, unknown>[];
    turmaAluno?: Record<string, unknown>[];
    ator?: { id: number; role: Role; empresa_id: number | null };
    professorDaTurma?: boolean;
  } = {},
) {
  const tabelas = {
    Certificado: repositorio(opcoes.certificados ?? []),
    Usuario: repositorio(opcoes.usuarios ?? [{ ...ALUNA }]),
    TurmaAluno: repositorio(
      opcoes.turmaAluno ?? [{ usuario_id: 7, turma_id: 40 }],
    ),
    Turma: repositorio([{ id: 40, nome: '7º A', ativa: true, empresa_id: 3 }]),
    Empresa: repositorio([{ id: 3, nome: 'Escola Horizonte' }]),
  };
  const progresso = opcoes.progresso ?? [
    {
      modulo_id: 8,
      titulo: 'Privacidade',
      total: 2,
      feitas: 2,
      ultima: new Date('2026-11-20T13:00:00Z'),
    },
  ];
  const banco = bancoFalso(tabelas, () => progresso);
  const acesso = {
    carregarAtor: jest
      .fn()
      .mockResolvedValue(
        opcoes.ator ?? { id: 1, role: Role.PLATFORM_ADMIN, empresa_id: null },
      ),
    assertPodeEditarJornada: jest.fn(() =>
      opcoes.professorDaTurma
        ? Promise.resolve({ id: 40 })
        : Promise.reject(new NotFoundException(TURMA_NAO_ENCONTRADA)),
    ),
  };
  const auditoria = { registrar: jest.fn() };
  const events = { emit: jest.fn() };
  const service = new CertificadoService(
    banco.dataSource as never,
    acesso as never,
    auditoria as never,
    events as never,
  );
  return { service, tabelas, banco, acesso, auditoria, events };
}

describe('emissão do certificado', () => {
  it('emite com nome real, turma ativa, escola e data da última aula', async () => {
    const { service, tabelas, events } = montar();

    const [novo] = await service.emitirPendentes(7, 8);

    expect(novo).toMatchObject({
      usuario_id: 7,
      modulo_id: 8,
      nome_aluno: 'Ana Clara Souza',
      turma_nome: '7º A',
      escola_nome: 'Escola Horizonte',
      modulo_titulo: 'Privacidade',
      concluido_em: new Date('2026-11-20T13:00:00Z'),
      revogado_em: null,
    });
    expect(novo.codigo).toMatch(FORMATO_CODIGO);
    expect(tabelas.Certificado.linhas).toHaveLength(1);
    expect(events.emit).toHaveBeenCalledWith(
      NOTIFICATION_EVENTS.certificadoEmitido,
      {
        usuarioId: 7,
        certificadoId: novo.id,
        moduloId: 8,
        modulo: 'Privacidade',
      },
    );
  });

  it('é idempotente: segunda chamada não emite nem abre transação', async () => {
    const { service, tabelas, banco, events } = montar();

    await service.emitirPendentes(7, 8);
    const segunda = await service.emitirPendentes(7, 8);

    expect(segunda).toEqual([]);
    expect(tabelas.Certificado.linhas).toHaveLength(1);
    expect(banco.transacoes.total).toBe(1);
    expect(events.emit).toHaveBeenCalledTimes(1);
  });

  it('confere de novo sob a trava: quem chegou antes já emitiu', async () => {
    const { service, tabelas, banco } = montar();
    // Outra requisição grava entre a checagem sem trava e a transação.
    banco.dataSource.transaction.mockImplementationOnce((cb) => {
      tabelas.Certificado.linhas.push({ id: 99, usuario_id: 7, modulo_id: 8 });
      return Promise.resolve(cb(banco.manager));
    });

    expect(await service.emitirPendentes(7, 8)).toEqual([]);
    expect(tabelas.Certificado.linhas).toHaveLength(1);
  });

  it('módulo incompleto não emite', async () => {
    const { service, tabelas } = montar({
      progresso: [
        {
          modulo_id: 8,
          titulo: 'Privacidade',
          total: 3,
          feitas: 2,
          ultima: null,
        },
      ],
    });

    expect(await service.emitirPendentes(7, 8)).toEqual([]);
    expect(tabelas.Certificado.linhas).toHaveLength(0);
  });

  it('sem nome usa o apelido; sem turma ativa, turma fica vazia', async () => {
    const { service } = montar({
      usuarios: [{ ...ALUNA, name: '', nickname: 'Raio' }],
      turmaAluno: [],
    });

    const [novo] = await service.emitirPendentes(7);

    expect(novo.nome_aluno).toBe('Raio');
    expect(novo.turma_nome).toBeNull();
  });

  it('conta anonimizada ou inativa não recebe certificado', async () => {
    const anonimizada = montar({
      usuarios: [{ ...ALUNA, anonimizado_em: new Date(), active: false }],
    });
    expect(await anonimizada.service.emitirPendentes(7)).toEqual([]);
  });

  it('falha na emissão ao concluir nunca sobe para a conclusão da aula', async () => {
    const { service, banco } = montar();
    banco.manager.query.mockRejectedValueOnce(new Error('banco fora'));

    await expect(service.emitirAoConcluir(7, 8)).resolves.toBeUndefined();
  });

  it('pedido do módulo ainda incompleto devolve 404 com orientação', async () => {
    const { service } = montar({ progresso: [] });

    await expect(service.meuDoModulo(7, 8)).rejects.toThrow(
      CERTIFICADO_INDISPONIVEL,
    );
  });
});

const EMITIDO = {
  id: 5,
  usuario_id: 7,
  modulo_id: 8,
  codigo: 'SP-ABCDE-23456',
  nome_aluno: 'Ana Clara Souza',
  turma_nome: '7º A',
  escola_nome: 'Escola Horizonte',
  modulo_titulo: 'Privacidade',
  concluido_em: new Date('2026-11-20T13:00:00Z'),
  emitido_em: new Date('2026-11-20T13:00:01Z'),
  revogado_em: null,
};

describe('acesso aos certificados', () => {
  it('aluno abre só o próprio certificado', async () => {
    const { service } = montar({ certificados: [{ ...EMITIDO }] });

    await expect(service.meu(7, 5)).resolves.toMatchObject({ id: 5 });
    await expect(service.meu(8, 5)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('professor de outra turma recebe 404 genérico', async () => {
    const { service } = montar({
      certificados: [{ ...EMITIDO }],
      ator: { id: 50, role: Role.TEACHER, empresa_id: 3 },
      professorDaTurma: false,
    });

    await expect(service.abrirNaGestao(50, 5)).rejects.toThrow(
      'Certificado não encontrado',
    );
    await expect(service.doAluno(50, 7)).rejects.toThrow(
      'Aluno não encontrado',
    );
  });

  it('professor da turma do aluno abre o certificado', async () => {
    const { service, acesso } = montar({
      certificados: [{ ...EMITIDO }],
      ator: { id: 50, role: Role.TEACHER, empresa_id: 3 },
      professorDaTurma: true,
    });

    await expect(service.abrirNaGestao(50, 5)).resolves.toMatchObject({
      nome_aluno: 'Ana Clara Souza',
    });
    expect(acesso.assertPodeEditarJornada).toHaveBeenCalledWith(
      expect.objectContaining({ id: 50 }),
      40,
    );
  });

  it('admin de outra escola recebe 404; da mesma escola, abre', async () => {
    const outra = montar({
      certificados: [{ ...EMITIDO }],
      ator: { id: 60, role: Role.ADMIN, empresa_id: 99 },
    });
    await expect(outra.service.abrirNaGestao(60, 5)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    const mesma = montar({
      certificados: [{ ...EMITIDO }],
      ator: { id: 61, role: Role.ADMIN, empresa_id: 3 },
    });
    await expect(mesma.service.abrirNaGestao(61, 5)).resolves.toMatchObject({
      id: 5,
    });
  });

  it('só a plataforma revoga; revogar de novo mantém a primeira data', async () => {
    const professor = montar({
      certificados: [{ ...EMITIDO }],
      ator: { id: 50, role: Role.TEACHER, empresa_id: 3 },
    });
    await expect(professor.service.revogar(50, 5)).rejects.toThrow(
      'Acesso negado',
    );

    const { service, auditoria } = montar({ certificados: [{ ...EMITIDO }] });
    const revogado = await service.revogar(1, 5);
    expect(revogado.revogado).toBe(true);
    const primeira = revogado.revogado_em;
    const outra = await service.revogar(1, 5);
    expect(outra.revogado_em).toBe(primeira);
    expect(auditoria.registrar).toHaveBeenCalledTimes(1);
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ acao: 'certificado.revogado', empresaId: 3 }),
      expect.anything(),
    );
  });
});

describe('verificação pública', () => {
  it('mostra só situação, módulo, escola, data e iniciais', async () => {
    const { service } = montar({ certificados: [{ ...EMITIDO }] });

    const resposta = await service.verificar('sp-abcde-23456');

    expect(resposta).toEqual({
      codigo: 'SP-ABCDE-23456',
      situacao: 'valido',
      modulo: 'Privacidade',
      escola: 'Escola Horizonte',
      concluido_em: '2026-11-20',
      iniciais: 'A. C. S.',
    });
    const texto = JSON.stringify(resposta);
    expect(texto).not.toContain('Ana');
    expect(texto).not.toContain('7º A');
    expect(texto).not.toContain('usuario');
  });

  it('revogado aparece como revogado', async () => {
    const { service } = montar({
      certificados: [{ ...EMITIDO, revogado_em: new Date() }],
    });
    expect((await service.verificar('SP-ABCDE-23456')).situacao).toBe(
      'revogado',
    );
  });

  it('código inválido ou inexistente: a mesma mensagem genérica', async () => {
    const { service, tabelas } = montar({ certificados: [{ ...EMITIDO }] });

    await expect(service.verificar('nada')).rejects.toThrow(
      'Certificado não encontrado',
    );
    await expect(service.verificar('SP-ZZZZZ-ZZZZZ')).rejects.toThrow(
      'Certificado não encontrado',
    );
    // Formato impossível nem chega ao banco.
    expect(tabelas.Certificado.findOne).toHaveBeenCalledTimes(1);
  });
});
