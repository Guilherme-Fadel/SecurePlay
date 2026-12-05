import { BadRequestException } from '@nestjs/common';
import {
  FOLGA_FECHAMENTO_MS,
  META_MAX,
  META_MIN,
  TETO_POR_ALUNO,
  contribuicao,
  ehSegunda,
  limitesDaSemana,
  meiaNoiteSP,
  metaSugerida,
  momentoDaConclusao,
  percentual,
  podeCancelar,
  podeEditarMeta,
  proximoStatus,
  rotuloDaSemana,
  segundaDaSemana,
  semanasDisponiveis,
  situacaoDe,
  somarComTeto,
  validarMeta,
  validarSemana,
} from './desafios-regras';
import type { StatusDesafio } from './turma-desafio.entity';

const SEMANA = '2026-12-07'; // segunda-feira
const inicio = new Date('2026-12-07T03:00:00Z'); // seg 00:00 em Brasília
const fim = new Date('2026-12-14T03:00:00Z'); // seg seguinte 00:00

function desafio(
  status: StatusDesafio = 'em_andamento',
  extra: Partial<{ meta: number; comeca_em: Date; termina_em: Date }> = {},
) {
  return { status, meta: 20, comeca_em: inicio, termina_em: fim, ...extra };
}

describe('semana no fuso de São Paulo', () => {
  it('meia-noite de Brasília é 03:00 UTC (sem horário de verão)', () => {
    expect(meiaNoiteSP('2026-12-07').toISOString()).toBe(
      '2026-12-07T03:00:00.000Z',
    );
    expect(meiaNoiteSP('2026-07-01').toISOString()).toBe(
      '2026-07-01T03:00:00.000Z',
    );
  });

  it('a segunda da semana segue o calendário de Brasília, não o UTC', () => {
    // Domingo 23:30 em Brasília = segunda 02:30 UTC: ainda é a semana anterior.
    expect(segundaDaSemana(new Date('2026-12-14T02:30:00Z'))).toBe(SEMANA);
    // Segunda 00:00 em Brasília em ponto: semana nova.
    expect(segundaDaSemana(new Date('2026-12-14T03:00:00Z'))).toBe(
      '2026-12-14',
    );
    expect(segundaDaSemana(new Date('2026-12-07T03:00:00Z'))).toBe(SEMANA);
    expect(segundaDaSemana(new Date('2026-12-10T15:00:00Z'))).toBe(SEMANA);
    // Virada de ano e de mês.
    expect(segundaDaSemana(new Date('2027-01-01T12:00:00Z'))).toBe(
      '2026-12-28',
    );
  });

  it('limites: segunda 00:00 até a segunda seguinte (fim exclusivo, domingo 23:59:59 incluso)', () => {
    const { inicio: i, fim: f } = limitesDaSemana(SEMANA);
    expect(i).toEqual(inicio);
    expect(f).toEqual(fim);
    expect(segundaDaSemana(new Date(f.getTime() - 1000))).toBe(SEMANA);
  });

  it('semanas disponíveis: a atual e as próximas quatro', () => {
    expect(semanasDisponiveis(new Date('2026-12-10T15:00:00Z'))).toEqual([
      '2026-12-07',
      '2026-12-14',
      '2026-12-21',
      '2026-12-28',
      '2027-01-04',
    ]);
  });

  it('reconhece segundas e recusa datas inválidas', () => {
    expect(ehSegunda('2026-12-07')).toBe(true);
    expect(ehSegunda('2026-12-08')).toBe(false);
    expect(ehSegunda('2026-02-31')).toBe(false);
    expect(ehSegunda('07/12/2026')).toBe(false);
    expect(rotuloDaSemana(SEMANA)).toBe('07/12 a 13/12');
  });

  it('semana atual começa agora; próxima começa na segunda 00:00', () => {
    const agora = new Date('2026-12-09T13:45:12.345Z');
    expect(validarSemana(SEMANA, agora)).toEqual({
      comecaEm: new Date('2026-12-09T13:45:12.000Z'),
      terminaEm: fim,
    });
    expect(validarSemana('2026-12-14', agora)).toEqual({
      comecaEm: new Date('2026-12-14T03:00:00Z'),
      terminaEm: new Date('2026-12-21T03:00:00Z'),
    });
  });

  it('recusa semana passada, além de 4 semanas ou que não começa na segunda', () => {
    const agora = new Date('2026-12-09T13:00:00Z');
    for (const semana of ['2026-11-30', '2027-01-11', '2026-12-08', 'x'])
      expect(() => validarSemana(semana, agora)).toThrow(BadRequestException);
    expect(() => validarSemana('2027-01-04', agora)).not.toThrow();
  });
});

describe('meta e teto por aluno', () => {
  it('meta entre 5 e 500, inteira', () => {
    expect(() => validarMeta(META_MIN)).not.toThrow();
    expect(() => validarMeta(META_MAX)).not.toThrow();
    for (const meta of [4, 501, 10.5, NaN])
      expect(() => validarMeta(meta)).toThrow(BadRequestException);
  });

  it('sugere 2 partidas por aluno ativo, dentro dos limites', () => {
    expect(metaSugerida(0)).toBe(5);
    expect(metaSugerida(2)).toBe(5);
    expect(metaSugerida(28)).toBe(56);
    expect(metaSugerida(400)).toBe(500);
  });

  it('cada aluno conta no máximo 5 partidas', () => {
    expect(TETO_POR_ALUNO).toBe(5);
    expect(contribuicao(0)).toBe(0);
    expect(contribuicao(3)).toBe(3);
    expect(contribuicao(5)).toBe(5);
    expect(contribuicao(40)).toBe(5);
    // Um aluno sozinho com 40 partidas não carrega a turma.
    expect(somarComTeto([40, 2, 0, 7])).toBe(12);
    expect(somarComTeto(new Map([[1, 9]]).values())).toBe(5);
  });

  it('percentual limitado a 100', () => {
    expect(percentual(5, 20)).toBe(25);
    expect(percentual(30, 20)).toBe(100);
    expect(percentual(0, 0)).toBe(0);
  });
});

describe('transições de status', () => {
  const durante = new Date('2026-12-10T15:00:00Z');

  it('em andamento conclui ao alcançar a meta', () => {
    expect(proximoStatus(desafio(), 19, durante)).toBeNull();
    expect(proximoStatus(desafio(), 20, durante)).toBe('concluido');
    expect(proximoStatus(desafio(), 25, durante)).toBe('concluido');
  });

  it('não batido só depois do fim da semana e da folga', () => {
    expect(proximoStatus(desafio(), 3, fim)).toBeNull();
    expect(
      proximoStatus(
        desafio(),
        3,
        new Date(fim.getTime() + FOLGA_FECHAMENTO_MS),
      ),
    ).toBe('nao_batido');
    // Meta batida dentro da semana e avaliada depois: ainda é conclusão.
    expect(
      proximoStatus(
        desafio(),
        20,
        new Date(fim.getTime() + 3 * 60 * 60 * 1000),
      ),
    ).toBe('concluido');
  });

  it('agendado não muda antes de começar', () => {
    expect(
      proximoStatus(desafio('em_andamento', { comeca_em: fim }), 99, durante),
    ).toBeNull();
  });

  it('idempotente: status final nunca muda de novo', () => {
    for (const status of ['concluido', 'nao_batido', 'cancelado'] as const) {
      expect(proximoStatus(desafio(status), 999, durante)).toBeNull();
      expect(
        proximoStatus(desafio(status), 0, new Date(fim.getTime() + 864e5)),
      ).toBeNull();
    }
  });

  it('momento da conclusão nunca passa do domingo 23:59:59', () => {
    expect(
      momentoDaConclusao(fim, new Date('2026-12-10T15:00:00.700Z')),
    ).toEqual(new Date('2026-12-10T15:00:00Z'));
    expect(momentoDaConclusao(fim, new Date(fim.getTime() + 3600e3))).toEqual(
      new Date(fim.getTime() - 1000),
    );
  });

  it('situação, edição da meta e cancelamento', () => {
    const futuro = desafio('em_andamento', {
      comeca_em: new Date('2026-12-14T03:00:00Z'),
      termina_em: new Date('2026-12-21T03:00:00Z'),
    });
    expect(situacaoDe(futuro, durante)).toBe('agendado');
    expect(situacaoDe(desafio(), durante)).toBe('em_andamento');
    expect(situacaoDe(desafio('nao_batido'), durante)).toBe('nao_batido');
    // Meta só antes de começar.
    expect(podeEditarMeta(futuro, durante)).toBe(true);
    expect(podeEditarMeta(desafio(), durante)).toBe(false);
    expect(podeEditarMeta(desafio('cancelado'), new Date(0))).toBe(false);
    // Cancela agendado ou em andamento; não depois do fim nem já fechado.
    expect(podeCancelar(futuro, durante)).toBe(true);
    expect(podeCancelar(desafio(), durante)).toBe(true);
    expect(podeCancelar(desafio(), fim)).toBe(false);
    expect(podeCancelar(desafio('concluido'), durante)).toBe(false);
    expect(podeCancelar(desafio('cancelado'), durante)).toBe(false);
  });
});
