import {
  Coletor,
  type ErroDocumento,
} from '../aula-documento/aula-documento.coletor';
import {
  MATERIAL_TIPOS,
  PLANO_AULA_LIMITES as L,
  PLANO_AULA_SCHEMA,
  type MaterialPlano,
  type PassoRoteiro,
  type PlanoAulaDocumento,
} from './plano-aula.contrato';

export type ResultadoPlano =
  | { ok: true; documento: PlanoAulaDocumento }
  | { ok: false; erros: ErroDocumento[] };

const CHAVES = [
  'schema',
  'objetivo',
  'roteiro',
  'atividade_offline',
  'perguntas',
  'materiais',
  'bncc',
] as const;

const EXTENSOES = Object.values(MATERIAL_TIPOS).map((t) => t.extensao);

/**
 * Chave S3 de material do plano: só arquivos da própria escola enviados pelo
 * upload da biblioteca (`planos/<empresa>/<hex>.<pdf|png|jpg|webp>`). URLs,
 * caminhos relativos e chaves de outras escolas são recusados.
 */
export function chaveMaterialValida(chave: string, empresaId: number): boolean {
  if (!Number.isInteger(empresaId) || empresaId < 1) return false;
  return (
    chave.length <= 200 &&
    new RegExp(
      `^planos/${empresaId}/[0-9a-f]{24}\\.(?:${EXTENSOES.join('|')})$`,
    ).test(chave)
  );
}

/** Tipo do material pela extensão da chave (para o ícone e a impressão). */
export function tipoDoMaterial(chave: string): 'pdf' | 'imagem' {
  return chave.endsWith('.pdf') ? 'pdf' : 'imagem';
}

/**
 * Valida e reconstrói o plano campo a campo (rascunho: campos podem estar
 * vazios; `pendenciasPlano` diz o que falta para salvar). Ids de BNCC só são
 * conferidos no formato aqui; a existência é conferida no banco pelo serviço.
 */
export function validarPlano(
  valor: unknown,
  contexto: { empresaId: number },
): ResultadoPlano {
  const c = new Coletor(1);
  let bytes = 0;
  try {
    bytes = Buffer.byteLength(JSON.stringify(valor) ?? '', 'utf8');
  } catch {
    return {
      ok: false,
      erros: [{ caminho: '', mensagem: 'Formato inválido' }],
    };
  }
  if (bytes > L.documentoBytes)
    return {
      ok: false,
      erros: [{ caminho: '', mensagem: 'O plano passou do tamanho máximo' }],
    };
  const d = c.objeto(valor, 'plano', CHAVES);
  if (!d) return { ok: false, erros: c.erros };
  if (d.schema !== PLANO_AULA_SCHEMA)
    c.erro('schema', 'Versão do formato inválida');
  const objetivo = c.texto(d.objetivo, 'objetivo', L.objetivo, true);
  const atividadeOffline = c.texto(
    d.atividade_offline,
    'atividade_offline',
    L.atividadeOffline,
    true,
  );

  const roteiro: PassoRoteiro[] = [];
  c.lista(d.roteiro, 'roteiro', L.passos).forEach((bruto, i) => {
    const caminho = `roteiro[${i}]`;
    const p = c.objeto(bruto, caminho, [
      'id',
      'titulo',
      'minutos',
      'descricao',
    ]);
    if (!p) return;
    roteiro.push({
      id: c.id(p.id, `${caminho}.id`),
      titulo: c.texto(p.titulo, `${caminho}.titulo`, L.tituloPasso),
      minutos: c.inteiro(
        p.minutos,
        `${caminho}.minutos`,
        L.minutosMin,
        L.minutosMax,
      ),
      descricao: c.texto(
        p.descricao,
        `${caminho}.descricao`,
        L.descricaoPasso,
        true,
      ),
    });
  });

  const perguntas = c
    .lista(d.perguntas, 'perguntas', L.perguntas)
    .map((p, i) => c.texto(p, `perguntas[${i}]`, L.pergunta));

  const materiais: MaterialPlano[] = [];
  c.lista(d.materiais, 'materiais', L.materiais).forEach((bruto, i) => {
    const caminho = `materiais[${i}]`;
    const m = c.objeto(bruto, caminho, ['id', 'nome', 'arquivo']);
    if (!m) return;
    let arquivo: string | null = null;
    if (m.arquivo !== undefined && m.arquivo !== null) {
      if (
        typeof m.arquivo !== 'string' ||
        !chaveMaterialValida(m.arquivo, contexto.empresaId)
      )
        c.erro(
          `${caminho}.arquivo`,
          'Arquivo inválido: envie um PDF ou imagem por este plano',
        );
      else arquivo = m.arquivo;
    }
    materiais.push({
      id: c.id(m.id, `${caminho}.id`),
      nome: c.texto(m.nome, `${caminho}.nome`, L.nomeMaterial),
      arquivo,
    });
  });

  const bncc: number[] = [];
  c.lista(d.bncc, 'bncc', L.bncc).forEach((id, i) => {
    if (
      !Number.isInteger(id) ||
      (id as number) < 1 ||
      (id as number) >= 2 ** 31
    )
      c.erro(`bncc[${i}]`, 'Habilidade inválida');
    else if (bncc.includes(id as number))
      c.erro(`bncc[${i}]`, 'Habilidade repetida');
    else bncc.push(id as number);
  });

  if (c.erros.length) return { ok: false, erros: c.erros };
  return {
    ok: true,
    documento: {
      schema: PLANO_AULA_SCHEMA,
      objetivo,
      roteiro,
      atividade_offline: atividadeOffline,
      perguntas,
      materiais,
      bncc,
    },
  };
}

/**
 * O que falta para salvar: objetivo, atividade offline e roteiro com ao menos
 * um passo nomeado; perguntas e materiais, se houver, completos.
 */
export function pendenciasPlano(doc: PlanoAulaDocumento): ErroDocumento[] {
  const pendencias: ErroDocumento[] = [];
  if (!doc.objetivo.trim())
    pendencias.push({ caminho: 'objetivo', mensagem: 'Escreva o objetivo' });
  if (!doc.atividade_offline.trim())
    pendencias.push({
      caminho: 'atividade_offline',
      mensagem: 'Descreva a atividade offline',
    });
  if (!doc.roteiro.length)
    pendencias.push({
      caminho: 'roteiro',
      mensagem: 'Inclua ao menos um passo no roteiro',
    });
  doc.roteiro.forEach((passo, i) => {
    if (!passo.titulo)
      pendencias.push({
        caminho: `roteiro[${i}].titulo`,
        mensagem: 'Dê um título ao passo',
      });
  });
  doc.perguntas.forEach((pergunta, i) => {
    if (!pergunta)
      pendencias.push({
        caminho: `perguntas[${i}]`,
        mensagem: 'Escreva a pergunta ou remova a linha',
      });
  });
  doc.materiais.forEach((material, i) => {
    if (!material.nome)
      pendencias.push({
        caminho: `materiais[${i}].nome`,
        mensagem: 'Dê um nome ao material',
      });
    if (!material.arquivo)
      pendencias.push({
        caminho: `materiais[${i}].arquivo`,
        mensagem: 'Envie o arquivo do material',
      });
  });
  return pendencias;
}
