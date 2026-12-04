import { AulaType } from '../aula/aula.entity';
import type {
  AulaDocumento,
  BlocoAula,
  EtapaAula,
} from '../aula-documento/aula-documento.contrato';

const etapa = (
  id: string,
  papel: EtapaAula['papel'],
  rotulo: string,
  titulo: string,
  blocos: BlocoAula[],
): EtapaAula => ({ id, papel, rotulo, titulo, blocos });

const texto = (id: string): BlocoAula => ({ id, tipo: 'texto', texto: '' });

/**
 * Documento inicial de uma aula nova, pelo formato principal. Só um ponto de
 * partida: o editor deixa trocar, apagar e criar etapas e blocos.
 */
export function modeloInicial(tipo: AulaType): AulaDocumento {
  const reflita = etapa(
    'reflita',
    'reflita',
    'Reflita',
    'Peça apoio e reflita',
    [
      texto('reflita-texto'),
      { id: 'reflita-pergunta', tipo: 'pergunta', texto: '' },
    ],
  );
  const comoAgir = etapa('como-agir', 'como_agir', 'Como agir', 'Como agir', [
    texto('como-agir-texto'),
  ]);

  const etapas: EtapaAula[] =
    tipo === AulaType.VIDEO
      ? [
          etapa('assista', 'entenda', 'Assista', 'Assista ao vídeo', [
            {
              id: 'video',
              tipo: 'video',
              arquivo: null,
              duracao_s: 0,
              obrigatorio: true,
              legenda: '',
            },
          ]),
          comoAgir,
        ]
      : tipo === AulaType.QUADRINHO
        ? [
            etapa('quadrinho', 'situacao', 'História', 'A história', [
              { id: 'quadrinho-paginas', tipo: 'quadrinho', paginas: [] },
            ]),
            reflita,
          ]
        : [
            etapa('entenda', 'entenda', 'Entenda', 'Entenda o tema', [
              texto('entenda-texto'),
              { id: 'entenda-objetivo', tipo: 'objetivo', texto: '' },
            ]),
            etapa('situacao', 'situacao', 'Situação', 'Situação para pensar', [
              texto('situacao-texto'),
              { id: 'situacao-alerta', tipo: 'alerta', texto: '' },
            ]),
            comoAgir,
            reflita,
          ];

  return { schema: 1, etapas, quiz: [] };
}
