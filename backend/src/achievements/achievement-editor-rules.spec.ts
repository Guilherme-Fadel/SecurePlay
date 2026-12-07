import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BadRequestException } from '@nestjs/common';
import { AchievementRequirement } from './entities/achievement.entity';
import { buildMetrics } from './achievement-metrics';
import {
  ACHIEVEMENT_GALLERY,
  assertPrerequisiteOrder,
  assertRequirement,
  EDITOR_REQUIREMENTS,
  isGalleryArt,
  isUploadedArt,
  plainText,
  REQUIREMENT_SPECS,
  ruleText,
} from './achievement-editor-rules';
import { calcLevel, xpForLevel } from '../common/utils/xp.utils';

describe('Editor de conquistas — regra contra o avaliador', () => {
  it('oferece exatamente as métricas que a trilha mede (buildMetrics)', () => {
    const measured = Object.keys(
      buildMetrics({
        stats: null,
        challenges_completed: 0,
        lessons_completed: 0,
        arcade: [],
      }),
    ).sort();
    expect([...EDITOR_REQUIREMENTS].sort()).toEqual(measured);
    expect([...EDITOR_REQUIREMENTS].sort()).toEqual(
      Object.values(AchievementRequirement).sort(),
    );
  });

  it.each([
    'xp_season',
    'rank',
    'achievement',
    'access_days',
    'process.exit()',
    '',
    null,
    42,
  ])('recusa métrica que o avaliador não mede: %p', (type) => {
    expect(() => assertRequirement(type, 1)).toThrow(BadRequestException);
  });

  it.each([0, -1, 1.5, Number.NaN, '10', null])(
    'recusa meta inválida: %p',
    (value) => {
      expect(() =>
        assertRequirement(AchievementRequirement.LESSONS_COMPLETED, value),
      ).toThrow(BadRequestException);
    },
  );

  it('respeita o limite seguro de cada métrica, inclusive nas bordas', () => {
    for (const type of EDITOR_REQUIREMENTS) {
      const { max } = REQUIREMENT_SPECS[type];
      expect(() => assertRequirement(type, 1)).not.toThrow();
      expect(() => assertRequirement(type, max)).not.toThrow();
      expect(() => assertRequirement(type, max + 1)).toThrow(
        BadRequestException,
      );
    }
  });

  it('descreve a regra em linguagem clara', () => {
    expect(ruleText(AchievementRequirement.LESSONS_COMPLETED, 10)).toBe(
      'Concluir 10 aulas',
    );
    expect(ruleText(AchievementRequirement.LESSONS_COMPLETED, 1)).toBe(
      'Concluir 1 aula',
    );
    expect(ruleText(AchievementRequirement.ARCADE_PLAYS, 5)).toBe(
      'Jogar 5 partidas nos Jogos',
    );
    expect(ruleText(AchievementRequirement.STREAK, 7)).toBe(
      'Manter 7 dias seguidos de acesso',
    );
    expect(ruleText(AchievementRequirement.TOTAL_XP, 25000)).toBe(
      'Acumular 25.000 XP',
    );
    expect(ruleText(AchievementRequirement.LEVEL, 5, 'Nova patente')).toBe(
      'Alcançar o nível 5, depois de ganhar “Nova patente”',
    );
  });

  it('o XP mínimo de um nível é o mesmo que calcLevel usa', () => {
    for (const level of [1, 2, 10, 1000]) {
      expect(calcLevel(xpForLevel(level))).toBe(level);
      expect(calcLevel(xpForLevel(level) - 1)).toBe(level - 1);
    }
  });
});

describe('Editor de conquistas — texto puro', () => {
  it('normaliza espaços e mantém o texto', () => {
    expect(plainText('  Primeira   missão ', 'O título', 3, 80)).toBe(
      'Primeira missão',
    );
    expect(
      plainText('Linha 1\r\n\r\n\r\nLinha 2', 'A descrição', 3, 300, {
        multiline: true,
      }),
    ).toBe('Linha 1\n\nLinha 2');
  });

  it.each([
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    'Olá <b>mundo</b>',
    'Aspas &quot;codificadas&quot;',
    'Controle \u0007 aqui',
  ])('recusa marcação ou controle: %p', (value) => {
    expect(() => plainText(value, 'O título', 3, 80)).toThrow(
      BadRequestException,
    );
  });

  it('recusa tamanho fora do limite e valor que não é texto', () => {
    expect(() => plainText('ab', 'O título', 3, 80)).toThrow(/entre 3 e 80/);
    expect(() => plainText('x'.repeat(81), 'O título', 3, 80)).toThrow(
      /entre 3 e 80/,
    );
    expect(() => plainText(undefined, 'O título', 3, 80)).toThrow(
      /obrigatório/,
    );
  });

  it('aceita símbolos comuns de texto (< sozinho, &, aspas)', () => {
    expect(plainText('Tom & Jerry: 2 < 3', 'O título', 3, 80)).toBe(
      'Tom & Jerry: 2 < 3',
    );
  });
});

describe('Editor de conquistas — ordem e arte', () => {
  it('exige a conquista anterior antes na ordem da trilha', () => {
    const before = { name: 'A', order_index: 10, tier: 1 };
    expect(() =>
      assertPrerequisiteOrder(before, { order_index: 20, tier: 1 }),
    ).not.toThrow();
    expect(() =>
      assertPrerequisiteOrder(before, { order_index: 10, tier: 2 }),
    ).not.toThrow();
    expect(() =>
      assertPrerequisiteOrder(before, { order_index: 10, tier: 1 }),
    ).toThrow(BadRequestException);
    expect(() =>
      assertPrerequisiteOrder(before, { order_index: 5, tier: 9 }),
    ).toThrow(/ordem/);
  });

  const folder = join(
    __dirname,
    '../../../frontend/src/assets/static/achievements',
  );
  // Só no repositório inteiro; uma imagem só do backend não tem a pasta do frontend.
  (existsSync(folder) ? it : it.skip)(
    'a galeria é a mesma lista de artes do frontend',
    () => {
      const files = readdirSync(folder)
        .filter((file) => file.endsWith('.webp'))
        .map((file) => file.replace(/\.webp$/, ''))
        .sort();
      expect([...ACHIEVEMENT_GALLERY].sort()).toEqual(files);
    },
  );

  it('aceita só galeria conhecida e arte enviada confirmada', () => {
    expect(isGalleryArt('galeria:elite-nivel-dez')).toBe(true);
    expect(isGalleryArt('galeria:../../etc/passwd')).toBe(false);
    expect(isGalleryArt('elite-nivel-dez')).toBe(false);
    expect(
      isUploadedArt(
        's3://bucket/collectibles/0b9c2f4e-1a2b-4c3d-8e9f-0a1b2c3d4e5f.png',
      ),
    ).toBe(true);
    expect(
      isUploadedArt(
        's3://bucket/collectibles/tmp/0b9c2f4e-1a2b-4c3d-8e9f-0a1b2c3d4e5f.png',
      ),
    ).toBe(false);
    expect(isUploadedArt('https://evil.example/a.png')).toBe(false);
    expect(isUploadedArt('javascript:alert(1)')).toBe(false);
  });
});
