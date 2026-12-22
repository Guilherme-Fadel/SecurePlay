import type { EntityManager } from 'typeorm';
import { Aula } from '../aula/aula.entity';
import { Modulo } from '../modulo/modulo.entity';
import type { Plano } from './plano.entity';
import type { ErroDocumento } from '../aula-documento/aula-documento.coletor';
import { habilidadesPorIds } from '../bncc/bncc-marcas';
import type { S3Service } from '../s3/s3.service';
import {
  MATERIAL_TIPOS,
  type PlanoAulaDocumento,
  type TipoMaterial,
} from './plano-aula.contrato';
import { tipoDoMaterial } from './plano-aula.validador';
import { materiaisNovos } from './planos.regras';

/** Materiais com link temporário (para ler, imprimir e mostrar no editor). */
export function materiaisComLink(s3: S3Service, doc: PlanoAulaDocumento) {
  return Promise.all(
    doc.materiais
      .filter((m) => m.arquivo)
      .map(async (m) => ({
        id: m.id,
        nome: m.nome,
        tipo: tipoDoMaterial(m.arquivo!),
        url: await s3.generatePresignedGetUrl(m.arquivo!).catch(() => null),
      })),
  );
}

/** O plano como o professor lê e imprime. */
export async function leituraDoPlano(
  manager: EntityManager,
  s3: S3Service,
  doc: PlanoAulaDocumento,
) {
  return {
    duracao_minutos: doc.roteiro.reduce((soma, p) => soma + p.minutos, 0),
    objetivo: doc.objetivo,
    roteiro: doc.roteiro,
    atividade_offline: doc.atividade_offline,
    perguntas: doc.perguntas,
    materiais: await materiaisComLink(s3, doc),
    bncc: (await habilidadesPorIds(manager, doc.bncc)).map((h) => ({
      id: h.id,
      codigo: h.codigo,
      descricao: h.descricao,
      eixo: h.eixo,
    })),
  };
}

/**
 * Arquivos novos precisam existir no S3 com o tipo da extensão e dentro do
 * tamanho. Os que já estavam no plano não são conferidos de novo.
 */
export async function conferirMateriais(
  s3: S3Service,
  doc: PlanoAulaDocumento,
  anterior?: PlanoAulaDocumento | null,
): Promise<ErroDocumento[]> {
  const erros: ErroDocumento[] = [];
  for (const { indice, chave } of materiaisNovos(doc, anterior)) {
    const caminho = `materiais[${indice}].arquivo`;
    const head = await s3.headObject(chave);
    const regra = head
      ? MATERIAL_TIPOS[head.contentType as TipoMaterial]
      : undefined;
    const extensao = chave.slice(chave.lastIndexOf('.') + 1);
    if (!head)
      erros.push({
        caminho,
        mensagem: 'Arquivo não encontrado. Envie de novo.',
      });
    else if (!regra || regra.extensao !== extensao)
      erros.push({ caminho, mensagem: 'Tipo de arquivo não permitido' });
    else if (head.contentLength > regra.maxBytes)
      erros.push({ caminho, mensagem: 'Arquivo maior que o permitido' });
  }
  return erros;
}

/** Nomes do módulo, da aula e de quem escreveu, para o cabeçalho do plano. */
export async function cabecalhoDoPlano(manager: EntityManager, plano: Plano) {
  const [modulo, aula, autor] = await Promise.all([
    manager.getRepository(Modulo).findOne({ where: { id: plano.modulo_id } }),
    plano.aula_id
      ? manager.getRepository(Aula).findOne({ where: { id: plano.aula_id } })
      : null,
    plano.autor_id
      ? manager.query<Array<{ name: string }>>(
          'SELECT name FROM usuario WHERE id = ?',
          [plano.autor_id],
        )
      : [],
  ]);
  return {
    modulo: { id: plano.modulo_id, titulo: modulo?.title ?? '' },
    aula: plano.aula_id
      ? { id: plano.aula_id, titulo: aula?.title ?? '' }
      : null,
    autor: plano.autor_id
      ? { id: plano.autor_id, nome: autor[0]?.name ?? '' }
      : null,
  };
}
