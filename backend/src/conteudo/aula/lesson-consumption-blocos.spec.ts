import { AulaType, FormatoConteudo } from './aula.entity';
import {
  consumptionError,
  hasConsumableContent,
  maxAllowedProgress,
} from './lesson-consumption';
import type { AulaDocumento } from '../aula-documento/aula-documento.contrato';

describe('aulas em blocos (ADR 0004)', () => {
  const blocos = {
    type: AulaType.TEXTO,
    duration: 0,
    pages: ['legado ignorado'],
    content_url: null as unknown as string,
    formato_conteudo: FormatoConteudo.BLOCOS,
  };
  const doc: AulaDocumento = {
    schema: 1,
    etapas: [
      {
        id: 'a',
        papel: 'entenda',
        rotulo: 'A',
        titulo: 'A',
        blocos: [
          {
            id: 'v',
            tipo: 'video',
            arquivo: null,
            duracao_s: 60,
            obrigatorio: true,
            legenda: '',
          },
        ],
      },
      {
        id: 'b',
        papel: 'livre',
        rotulo: 'B',
        titulo: 'B',
        blocos: [{ id: 't', tipo: 'texto', texto: 'x' }],
      },
    ],
    quiz: [],
  };

  it('libera a etapa seguinte só depois do tempo mínimo dos blocos', () => {
    expect(maxAllowedProgress(blocos, 0, doc)).toBe(50);
    expect(maxAllowedProgress(blocos, 29_000, doc)).toBe(50);
    expect(maxAllowedProgress(blocos, 30_000, doc)).toBe(100);
  });

  it('exige chegar à última etapa e ignora pages legado', () => {
    expect(consumptionError(blocos, 50, doc)).toMatch(/última etapa/);
    expect(consumptionError(blocos, 99, doc)).toBeNull();
    expect(hasConsumableContent(blocos, null)).toBe(false);
  });
});
