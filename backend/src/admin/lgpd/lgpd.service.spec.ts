import { BadRequestException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { idadeEm } from '../../common/legal/termos';
import { LgpdService } from './lgpd.service';
import { RetencaoService } from './retencao.service';

const semBanco = {
  transaction: () => {
    throw new Error('não deveria abrir transação');
  },
} as unknown as DataSource;
const servico = () => new LgpdService(semBanco, { emit: jest.fn() } as never);

describe('LgpdService (validações antes de tocar no banco)', () => {
  it('exige motivo entre 5 e 300 caracteres para anonimizar', async () => {
    await expect(
      servico().anonimizar({ atorId: 1, empresaId: 1 }, 2, ' '),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      servico().anonimizar({ atorId: 1, empresaId: 1 }, 2, 'x'.repeat(301)),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('não deixa anonimizar a própria conta', async () => {
    await expect(
      servico().anonimizar({ atorId: 7, empresaId: 1 }, 7, 'pedido do titular'),
    ).rejects.toThrow('própria conta');
  });

  it('rejeita situação de consentimento desconhecida', async () => {
    await expect(
      servico().registrarConsentimento(
        { atorId: 1, empresaId: 1 },
        2,
        'talvez',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('exige descrição ao confirmar o consentimento', async () => {
    await expect(
      servico().registrarConsentimento(
        { atorId: 1, empresaId: 1 },
        2,
        'confirmado',
      ),
    ).rejects.toThrow('como o consentimento foi obtido');
  });
});

describe('idadeEm', () => {
  const ref = new Date('2026-12-04T12:00:00Z');
  it('conta anos completos', () => {
    expect(idadeEm('2013-12-04', ref)).toBe(13);
    expect(idadeEm('2013-12-05', ref)).toBe(12);
    expect(idadeEm(null, ref)).toBeNull();
  });
});

describe('RetencaoService', () => {
  it('fica desligada sem RETENCAO_CONTA_INATIVA_DIAS válido', () => {
    const mk = (v: unknown) =>
      new RetencaoService(
        {} as never,
        { get: () => v } as never,
        {} as never,
        {} as never,
        {} as never,
      );
    expect(mk(undefined).diasDeInatividade()).toBe(0);
    expect(mk('10').diasDeInatividade()).toBe(0);
    expect(mk('730').diasDeInatividade()).toBe(730);
  });
});

describe('LgpdService.aplicarAnonimizacao', () => {
  it('apaga os certificados da conta, que guardam o nome real', async () => {
    const manager = {
      update: jest.fn().mockResolvedValue({}),
      query: jest.fn().mockResolvedValue([]),
    };
    await servico().aplicarAnonimizacao(
      manager as never,
      {
        id: 9,
        email: null,
        session_version: 0,
      } as never,
    );

    expect(manager.query).toHaveBeenCalledWith(
      'DELETE FROM certificado WHERE usuario_id = ?',
      [9],
    );
  });
});

describe('LgpdService.aplicarAnonimizacao — responsáveis', () => {
  it('apaga os e-mails dos responsáveis e os links do relatório do aluno', async () => {
    const manager = {
      update: jest.fn().mockResolvedValue({}),
      query: jest.fn().mockResolvedValue([]),
    };
    await servico().aplicarAnonimizacao(
      manager as never,
      { id: 9, email: null, session_version: 0 } as never,
    );

    expect(manager.query).toHaveBeenCalledWith(
      'DELETE FROM responsavel_relatorio_link WHERE aluno_id = ?',
      [9],
    );
    expect(manager.query).toHaveBeenCalledWith(
      'DELETE FROM responsavel_aluno WHERE aluno_id = ?',
      [9],
    );
    expect(manager.query).toHaveBeenCalledWith(
      'DELETE FROM relatorio_email_preferencia WHERE usuario_id = ?',
      [9],
    );
  });

  it('troca o apelido guardado nos resultados do modo ao vivo pelo nome anônimo', async () => {
    const manager = {
      update: jest.fn().mockResolvedValue({}),
      query: jest.fn().mockResolvedValue([]),
    };
    await servico().aplicarAnonimizacao(
      manager as never,
      { id: 9, email: null, session_version: 0 } as never,
    );
    expect(manager.query).toHaveBeenCalledWith(
      'UPDATE sala_ao_vivo_resultado SET apelido = ? WHERE usuario_id = ?',
      [expect.any(String), 9],
    );
  });
});

describe('LgpdService.aplicarAnonimizacao — acessibilidade', () => {
  it('apaga as preferências de acessibilidade da conta', async () => {
    const manager = {
      update: jest.fn().mockResolvedValue({}),
      query: jest.fn().mockResolvedValue([]),
    };
    await servico().aplicarAnonimizacao(
      manager as never,
      { id: 9, email: null, session_version: 0 } as never,
    );

    expect(manager.query).toHaveBeenCalledWith(
      'DELETE FROM usuario_preferencia_acessibilidade WHERE usuario_id = ?',
      [9],
    );
  });
});

describe('LgpdService.aplicarAnonimizacao — login pela escola', () => {
  it('apaga o vínculo com o Google (sub e e-mail) da conta', async () => {
    const manager = {
      update: jest.fn().mockResolvedValue({}),
      query: jest.fn().mockResolvedValue([]),
    };
    await servico().aplicarAnonimizacao(
      manager as never,
      { id: 9, email: null, session_version: 0 } as never,
    );

    expect(manager.query).toHaveBeenCalledWith(
      'DELETE FROM usuario_login_externo WHERE usuario_id = ?',
      [9],
    );
  });
});
