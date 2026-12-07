import { NotFoundException } from '@nestjs/common';
import { Role } from '../auth/roles.enum';
import { TurmaAluno } from '../turma/entities/turma-aluno.entity';
import { Usuario } from '../usuario/usuario.entity';
import { MemoriaSalaAoVivoStore } from './ao-vivo-test-support';
import { AoVivoService } from './ao-vivo.service';
import { AoVivoAlunoService } from './ao-vivo-aluno.service';
import { AoVivoMotor, type EmissorAoVivo } from './ao-vivo-motor';
import { carregarPerguntas } from './ao-vivo-perguntas';
import type { VisaoAluno } from './ao-vivo.visoes';

/** Montagem dos testes do modo ao vivo: store em memória, escopo e banco simulados. */

export const PERGUNTAS = [
  {
    texto: 'Qual senha é mais forte?',
    alternativas: ['123', 'Baleia!Danca8Lua', 'abc'],
    correta: 1,
  },
  {
    texto: 'Link estranho: o que fazer?',
    alternativas: ['Clicar', 'Pedir ajuda'],
    correta: 1,
  },
];

export const TURMA = { id: 4, empresa_id: 2, ativa: true };
export const PROFESSOR = 50;
export const OUTRO_PROFESSOR = 51;

export interface Aluno {
  id: number;
  role: Role;
  active: boolean;
  empresa_id: number;
  nickname: string | null;
  turma: number | null;
}

export function montar() {
  const alunos = new Map<number, Aluno>();
  const aluno = (id: number, extra: Partial<Aluno> = {}) => {
    alunos.set(id, {
      id,
      role: Role.USER,
      active: true,
      empresa_id: TURMA.empresa_id,
      nickname: `Heroi${id}`,
      turma: TURMA.id,
      ...extra,
    });
    return id;
  };
  const dataSource = {
    manager: {},
    getRepository: jest.fn((entidade: unknown) => ({
      findOne: jest.fn(
        ({ where }: { where: { id?: number; usuario_id?: number } }) => {
          if (entidade === Usuario)
            return Promise.resolve(alunos.get(where.id!) ?? null);
          if (entidade === TurmaAluno) {
            const a = alunos.get(where.usuario_id!);
            return Promise.resolve(
              a?.turma ? { usuario_id: a.id, turma_id: a.turma } : null,
            );
          }
          return Promise.resolve(null);
        },
      ),
    })),
  };
  const acesso = {
    carregarAtor: jest.fn((id: number) =>
      Promise.resolve({ id, role: Role.TEACHER, empresa_id: TURMA.empresa_id }),
    ),
    assertPodeEditarJornada: jest.fn((ator: { id: number }, turmaId: number) =>
      ator.id === PROFESSOR && turmaId === TURMA.id
        ? Promise.resolve(TURMA)
        : Promise.reject(new NotFoundException('Turma não encontrada')),
    ),
  };
  const registro = { gravar: jest.fn().mockResolvedValue(77) };
  const store = new MemoriaSalaAoVivoStore();
  const motor = new AoVivoMotor(store, registro as never);
  const service = new AoVivoService(
    dataSource as never,
    acesso as never,
    motor,
  );
  const alunosService = new AoVivoAlunoService(dataSource as never, motor);
  const emitidos: Array<{ tipo: string; usuarioId?: number; visao?: unknown }> =
    [];
  const emissor: EmissorAoVivo = {
    professor: (_sala, visao) => emitidos.push({ tipo: 'professor', visao }),
    aluno: (_sala, usuarioId, visao) =>
      emitidos.push({ tipo: 'aluno', usuarioId, visao }),
    removido: (_sala, usuarioId) =>
      emitidos.push({ tipo: 'removido', usuarioId }),
  };
  motor.definirEmissor(emissor);
  (carregarPerguntas as jest.Mock).mockResolvedValue({
    titulo: 'Senhas fortes',
    perguntas: PERGUNTAS.map((p) => ({
      ...p,
      alternativas: [...p.alternativas],
    })),
  });
  return {
    service,
    alunosService,
    motor,
    store,
    registro,
    acesso,
    aluno,
    alunos,
    emitidos,
  };
}

export async function salaPronta(ctx: Contexto, alunos = [10, 11]) {
  const sala = await ctx.service.criar(PROFESSOR, TURMA.id, {
    fonte: 'aula',
    fonte_id: 9,
    tempo: 20,
  });
  for (const id of alunos) {
    ctx.aluno(id);
    await ctx.alunosService.entrar(id, sala.codigo);
  }
  await ctx.service.apresentar(PROFESSOR, sala.id);
  return sala;
}

export const ultimaDoAluno = (ctx: Contexto, usuarioId: number) =>
  [...ctx.emitidos]
    .reverse()
    .find((e) => e.tipo === 'aluno' && e.usuarioId === usuarioId)
    ?.visao as VisaoAluno;

export type Contexto = ReturnType<typeof montar>;
