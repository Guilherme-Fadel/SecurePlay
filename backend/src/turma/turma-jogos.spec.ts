import { ConflictException, NotFoundException } from '@nestjs/common';
import { Role } from '../auth/roles.enum';
import { Turma } from './entities/turma.entity';
import {
  NIVEL_ACIMA_DA_FAIXA,
  aplicarJogos,
  jogosDaTurma,
} from './turma-jogos';
import { TurmaJogosService } from './turma-jogos.service';
import { TurmaAcessoService } from './turma-acesso.service';

function turma(extra: Partial<Turma> = {}): Turma {
  return {
    id: 7,
    empresa_id: 10,
    nome: '1º A',
    ano_letivo: 2026,
    ativa: true,
    faixa_etaria: '9-10',
    nivel_jogos: null,
    niveis_jogos: null,
    ...extra,
  } as Turma;
}

describe('jogos da turma (J8) — regras', () => {
  it('turma existente sem colunas preenchidas: 9 a 10 anos e automático', () => {
    expect(
      jogosDaTurma({ ...turma(), faixa_etaria: undefined } as unknown as Turma),
    ).toEqual({ faixa_etaria: '9-10', nivel_jogos: null, niveis_jogos: {} });
  });

  it('aplica faixa, trava geral e por jogo; null destrava', () => {
    const t = turma();
    expect(
      aplicarJogos(t, {
        faixa_etaria: '6-8',
        nivel_jogos: 2,
        niveis_jogos: { termotech: 1, 'quiz-relampago': null },
      }),
    ).toEqual({
      faixa_etaria: '6-8',
      nivel_jogos: 2,
      niveis_jogos: { termotech: 1 },
    });
    expect(t.niveis_jogos).toEqual({ termotech: 1 });
    aplicarJogos(t, { nivel_jogos: null, niveis_jogos: {} });
    expect(t.nivel_jogos).toBeNull();
    expect(t.niveis_jogos).toBeNull();
  });

  it('recusa Difícil em turma de 6 a 8, jogo desconhecido e valores fora da lista', () => {
    expect(() =>
      aplicarJogos(turma(), { faixa_etaria: '6-8', nivel_jogos: 3 }),
    ).toThrow(NIVEL_ACIMA_DA_FAIXA);
    expect(() =>
      aplicarJogos(turma({ faixa_etaria: '6-8' }), {
        niveis_jogos: { termotech: 3 },
      }),
    ).toThrow(NIVEL_ACIMA_DA_FAIXA);
    expect(() =>
      aplicarJogos(turma(), { niveis_jogos: { 'jogo-novo': 1 } }),
    ).toThrow('Jogo desconhecido');
    expect(() => aplicarJogos(turma(), { faixa_etaria: '5-7' })).toThrow();
    expect(() => aplicarJogos(turma(), { nivel_jogos: 4 })).toThrow();
  });

  it('mudar para 6 a 8 anos desce travas já salvas no Difícil para o Médio', () => {
    const t = turma({ nivel_jogos: 3, niveis_jogos: { termotech: 3 } });
    expect(aplicarJogos(t, { faixa_etaria: '6-8' })).toEqual({
      faixa_etaria: '6-8',
      nivel_jogos: 2,
      niveis_jogos: { termotech: 2 },
    });
  });
});

describe('TurmaJogosService', () => {
  const setup = (alvo: Turma | null, role = Role.TEACHER) => {
    const save = jest.fn((t: Turma) => Promise.resolve(t));
    const manager = { getRepository: () => ({ save }) };
    const dataSource = {
      transaction: (trabalho: (m: unknown) => Promise<unknown>) =>
        trabalho(manager),
    };
    const acesso = {
      carregarAtor: jest
        .fn()
        .mockResolvedValue({ id: 5, role, empresa_id: 10 }),
      assertPodeEditarJornada: jest.fn(() =>
        alvo ? Promise.resolve(alvo) : Promise.reject(new NotFoundException()),
      ),
    };
    const audit = { registrar: jest.fn().mockResolvedValue(undefined) };
    const service = new TurmaJogosService(
      dataSource as never,
      acesso as unknown as TurmaAcessoService,
      audit as never,
    );
    return { service, acesso, audit, save, manager };
  };

  it('professor vinculado trava o nível com a turma bloqueada e audita', async () => {
    const alvo = turma();
    const { service, acesso, audit, save, manager } = setup(alvo);
    const jogos = await service.definirNiveis(5, 7, { nivel_jogos: 1 });
    expect(jogos.nivel_jogos).toBe(1);
    expect(acesso.assertPodeEditarJornada).toHaveBeenCalledWith(
      { id: 5, role: Role.TEACHER, empresa_id: 10 },
      7,
      { manager, lock: true },
    );
    expect(save).toHaveBeenCalledWith(alvo);
    expect(audit.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ acao: 'turma.niveis_jogos', alvoId: 7 }),
      manager,
    );
  });

  it('fora do escopo (outra escola ou professor sem vínculo) é 404 e nada muda', async () => {
    const { service, save } = setup(null);
    await expect(
      service.definirNiveis(5, 7, { nivel_jogos: 1 }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(save).not.toHaveBeenCalled();
  });

  it('turma arquivada não muda', async () => {
    const { service, save } = setup(turma({ ativa: false }));
    await expect(
      service.definirNiveis(5, 7, { nivel_jogos: 1 }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(save).not.toHaveBeenCalled();
  });

  it('não muda a faixa etária', async () => {
    const alvo = turma({ faixa_etaria: '6-8' });
    const { service } = setup(alvo);
    await service.definirNiveis(5, 7, {
      faixa_etaria: '9-10',
      nivel_jogos: 2,
    } as never);
    expect(alvo.faixa_etaria).toBe('6-8');
  });
});
