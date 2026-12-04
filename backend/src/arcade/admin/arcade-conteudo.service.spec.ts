import { BadRequestException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import {
  PhishingDifficulty,
  PhishingKind,
} from '../entities/phishing-sample.entity';
import { ArcadeConteudoService } from './arcade-conteudo.service';

const semBanco = {
  getRepository: () => {
    throw new Error('não deveria acessar o banco');
  },
} as unknown as DataSource;
const servico = () => new ArcadeConteudoService(semBanco);

describe('ArcadeConteudoService (validações antes do banco)', () => {
  const base = {
    challenge_id: 1,
    text: 'Qual é a senha mais forte?',
    options: ['123', 'Frase longa'],
    correct_index: 1,
  };

  it('rejeita resposta certa fora das alternativas', async () => {
    await expect(
      servico().salvarPergunta({ ...base, correct_index: 2 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejeita alternativas repetidas, ignorando maiúsculas e espaços', async () => {
    await expect(
      servico().salvarPergunta({
        ...base,
        options: ['Sim', ' sim '],
        correct_index: 0,
      }),
    ).rejects.toThrow('não podem se repetir');
  });

  it('mensagem segura não pode ter sinais de golpe', async () => {
    await expect(
      servico().salvarAmostra({
        kind: PhishingKind.EMAIL,
        content: { body: 'Seu holerite está disponível.' },
        is_phishing: false,
        signals: ['url'],
        explanation: 'Remetente oficial, sem pedido de dados.',
        difficulty: PhishingDifficulty.INICIANTE,
        active: true,
      }),
    ).rejects.toThrow('Mensagem segura');
  });
});
