import { NotFoundException } from '@nestjs/common';
import { Role } from '../auth/roles.enum';
import { TURMA_NAO_ENCONTRADA } from '../turma/turma-acesso.service';
import { ResponsaveisService } from './responsaveis.service';
import { ResponsaveisEnvioService } from './responsaveis-envio.service';
import { bancoFalso, repositorio } from './responsaveis-banco.fake-spec';

/**
 * Gestão dos responsáveis sobre o banco em memória, com a regra de escopo real
 * (alunoNoEscopo). Atores: 1 plataforma, 2 admin da escola 3, 3 admin da escola
 * 4, 5 professor da turma 40, 6 professor sem turma. Alunos: 7 (turma 40),
 * 8 (turma 41), 9 (anonimizado, turma 40). Quem usa precisa simular
 * `./responsaveis-dados` (carregarAluno) com jest.mock.
 */
const atores = new Map([
  [1, { id: 1, role: Role.PLATFORM_ADMIN, empresa_id: null }],
  [2, { id: 2, role: Role.ADMIN, empresa_id: 3 }],
  [3, { id: 3, role: Role.ADMIN, empresa_id: 4 }],
  [5, { id: 5, role: Role.TEACHER, empresa_id: 3 }],
  [6, { id: 6, role: Role.TEACHER, empresa_id: 3 }],
]);
const turmas = new Map([
  [40, { id: 40, empresa_id: 3, nome: '5º A', ativa: true }],
  [41, { id: 41, empresa_id: 3, nome: '5º B', ativa: true }],
]);

export function montarGestao(opcoes: { cota?: number } = {}) {
  process.env.JWT_SECRET = 'segredo-de-teste';
  process.env.EMAIL_RESPONSAVEIS_DAILY_LIMIT = String(opcoes.cota ?? 80);
  const tabelas = {
    ResponsavelAluno: repositorio([]),
    ResponsavelRelatorioLink: repositorio([]),
    Usuario: repositorio([
      {
        id: 7,
        role: Role.USER,
        empresa_id: 3,
        active: true,
        name: 'Ana Souza',
      },
      { id: 8, role: Role.USER, empresa_id: 3, active: true, name: 'Bia Reis' },
      {
        id: 9,
        role: Role.USER,
        empresa_id: 3,
        active: true,
        anonimizado_em: new Date(),
      },
    ]),
    TurmaAluno: repositorio([
      { usuario_id: 7, turma_id: 40 },
      { usuario_id: 8, turma_id: 41 },
      { usuario_id: 9, turma_id: 40 },
    ]),
  };
  const { dataSource } = bancoFalso(tabelas);
  const acesso = {
    carregarAtor: jest.fn((id: number) => Promise.resolve(atores.get(id))),
    assertPodeEditarJornada: jest.fn(
      (
        ator: { id: number; role: Role; empresa_id: number | null },
        id: number,
      ) => {
        const turma = turmas.get(id);
        const ok =
          turma &&
          (ator.role === Role.PLATFORM_ADMIN ||
            (ator.role === Role.ADMIN &&
              ator.empresa_id === turma.empresa_id) ||
            (ator.id === 5 && id === 40));
        return ok
          ? Promise.resolve(turma)
          : Promise.reject(new NotFoundException(TURMA_NAO_ENCONTRADA));
      },
    ),
  };
  const contadores = new Map<string, number>();
  const redis = {
    incrBy: jest.fn((chave: string, n: number) => {
      contadores.set(chave, (contadores.get(chave) ?? 0) + n);
      return Promise.resolve(contadores.get(chave)!);
    }),
  };
  const email = {
    sendComposed: jest.fn().mockResolvedValue(undefined),
    siteUrl: (caminho: string, fragmento?: string) =>
      `https://secureplaybr.com${caminho}${fragmento ? `#${fragmento}` : ''}`,
  };
  const auditoria = { registrar: jest.fn().mockResolvedValue(undefined) };
  const envio = new ResponsaveisEnvioService(
    dataSource as never,
    email as never,
    redis as never,
  );
  const servico = new ResponsaveisService(
    dataSource as never,
    acesso as never,
    auditoria as never,
    envio,
  );
  return { servico, tabelas, email, auditoria, redis };
}
