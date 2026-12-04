# ADR 0004 - Aulas em etapas e blocos, com construtor no admin

Status: Aceito. Data: 2026-12-04.

## Context

Aulas eram criadas direto no banco. O conteúdo ficava em `aula.pages` (lista de textos ou chaves de imagem) e o `type` (video, quadrinho, texto) decidia como a lista era lida. As etapas Entenda, Situação, Como agir e Reflita eram adivinhadas pelo título de cada página (`lessonSteps.ts`). Não dava para misturar formatos (um vídeo numa aula de leitura) nem personalizar etapas, e o quiz não tinha explicação.

## Decision

1) **Documento de aula versionado.** O conteúdo passa a ser um JSON (`AulaDocumento`) com etapas, blocos e quiz, guardado por versão em `aula_versao` (rascunho, publicada, arquivada). `aula.versao_publicada_id` aponta a versão no ar; `aula.formato_conteudo` diz se a aula usa `legado` ou `blocos`.
2) **Contrato único.** `backend/src/conteudo/aula-documento/aula-documento.contrato.ts` é a fonte da verdade. `frontend/src/lib/aulaDocumento/contrato.ts` é cópia byte a byte, conferida por `npm run test:aula-documento`.
3) **`type` vira formato principal.** Continua no banco para lista e mapa, e define o modelo inicial no editor. Qualquer etapa aceita qualquer bloco.
4) **Quiz publicado continua em `aula_quiz`.** Ao publicar, as perguntas do documento são gravadas em `aula_quiz` (com `chave` fixa e `explicacao`). A correção segue no servidor.
5) **Só o administrador da plataforma** cria e edita aulas (catálogo global).

## Segurança (obrigatório em qualquer código que toque o documento)

- **Validação no servidor, sempre.** Todo documento recebido passa por `validarDocumento(entrada, { aulaId })` antes de ser salvo. O validador reconstrói o objeto campo a campo, recusa campos desconhecidos, tipos de bloco desconhecidos, ids inválidos ou repetidos e documentos acima de 96 KB.
- **Texto é texto.** Nenhum campo aceita HTML: o validador recusa qualquer `<` seguido de letra, `/`, `!` ou `?`, remove caracteres de controle e invisíveis bidi/zero-width, e normaliza para NFC. O bloco de texto aceita só a marcação mínima (parágrafo, "- " lista, `**negrito**`, `*itálico*`), lida por `lerTextoRico` e renderizada por `TextoRico.tsx` como nós de texto do React.
- **Sem HTML cru no front.** `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML` e `insertAdjacentHTML` são erro de lint (`no-restricted-syntax` em `frontend/eslint.config.mjs`).
- **Mídia nunca é URL.** Blocos guardam só chaves S3 da própria aula (`modulos/<m>/aulas/<aulaId>/midia/<24 hex>.<ext>` ou as chaves legadas `video.mp4` e `pages/N`). URLs, `javascript:`, caminhos relativos e chaves de outra aula são recusados. O servidor troca chaves por URLs assinadas (`documentoParaAluno`) na hora de servir.
- **Resposta certa nunca vai para o aluno.** `documentoParaAluno` não inclui o quiz; perguntas saem de `aula_quiz` sem `correct_index`. A explicação só aparece no resultado da correção.
- **Rascunho é privado.** Rotas de aluno só leem a versão publicada. Prévia de rascunho é rota de admin.
- **Upload.** Presign só para admin da plataforma, tipo e tamanho travados na política do POST assinado, chave gerada pelo servidor com sufixo aleatório. Ao publicar, o servidor confere (HEAD) que cada arquivo existe e tem o tipo esperado.
- **Concorrência.** Salvar rascunho exige a `revisao` lida; revisão diferente devolve 409 em vez de sobrescrever.
- **Auditoria.** Criar, publicar, despublicar, restaurar e apagar aula entram em Eventos administrativos.

## API combinada entre as fases

Rotas de admin, todas com `@Roles(Role.PLATFORM_ADMIN)`, sob `platform/admin/conteudo`:

| Método e rota | Corpo | Resposta |
| --- | --- | --- |
| GET `modulos` | | módulos com suas aulas: id, title, order, section_name, type, formato_conteudo, active, tem_rascunho, versao_publicada, updated_at |
| POST `aulas` | modulo_id, title, description, type, xp, duration, section_name, order? | aula criada (active=false, formato blocos) com rascunho no modelo inicial do `type` |
| GET `aulas/:id` | | metadados, `rascunho` { revisao, documento, updated_at } ou null, `publicada` { numero, publicado_em, publicado_por } ou null, `pendencias` |
| PATCH `aulas/:id` | metadados | aula |
| PUT `aulas/:id/rascunho` | { revisao, documento } | { revisao, pendencias } · 409 se a revisão mudou · 400 com `erros` |
| DELETE `aulas/:id/rascunho` | | 204 |
| POST `aulas/:id/publicar` | { revisao } | { numero } · 422 com `pendencias` |
| POST `aulas/:id/despublicar` | | 204 |
| GET `aulas/:id/versoes` | | lista de versões publicadas |
| POST `aulas/:id/versoes/:numero/restaurar` | | novo rascunho a partir da versão |
| GET `aulas/:id/previa` | | `AulaDocumentoPublico` do rascunho (URLs assinadas) |
| POST `aulas/:id/midia` | { tipo: imagem ou video, contentType } | { uploadUrl, fields, chave } |
| PATCH `modulos/:id/ordem` | { aulaIds } | 204 |

Rota de aluno `GET conteudo/aulas/:id` passa a devolver também `formato_conteudo` e, quando `blocos`, `documento: AulaDocumentoPublico`. Para aulas em blocos, `last_page` guarda o índice da etapa e o limite de avanço usa `etapaMaximaPermitida` (`aula-documento.consumo.ts`). `POST conteudo/aulas/:id/quiz` passa a devolver `explicacao` em cada correção.

## Módulos

`platform/admin/conteudo/modulos` também cria, edita, publica (`active`) e exclui módulos (só vazios e fora das turmas). A arte do módulo (`modulo.thumbnail`) só aceita `galeria:<nome>` de uma lista fixa ou uma chave enviada por `POST modulos/:id/arte` (`modulos/<id>/arte/<24 hex>.<ext>`, conferida no S3 antes de gravar). URL nunca é aceita; a chave é assinada no servidor para o aluno. `xp_total` do módulo é a soma do XP das aulas e é recalculado a cada mudança de aula.

## Implantação e migração das aulas antigas

1. Rodar as migrações `1794528000000-create-aula-versao` e `1794528000001-aula-quiz-explicacao` (`npm run db:migrate`).
2. Publicar backend e frontend.
3. `npm run db:aulas-blocos` mostra o plano sem gravar; `npm run db:aulas-blocos -- --aplicar` grava, uma transação por aula.

A conversão (`aula-documento.legado.ts`) segue o mesmo padrão do player antigo de leitura (Entenda, Situação, Como agir, Reflita; fora do padrão, uma etapa por página). Aula completa vira a versão 1 publicada, sem mudar `active`. Aula com mídia faltando (vídeo com URL externa, quadrinho sem páginas) fica com rascunho e pendências e, para o aluno, continua sem conteúdo, como já estava. Documento que o validador recusa não é tocado. O script só mexe em aulas `legado`, então pode rodar de novo.

## Alternatives

- **Uma tabela por etapa e por bloco.** Reordenar e publicar exigiriam muitas escritas e a prévia do rascunho precisaria de tabelas espelho. Recusada.
- **HTML sanitizado (editor rico com DOMPurify).** Mais liberdade visual, mas cada sanitizador é superfície de ataque e a identidade visual ficaria na mão de quem escreve. Recusada em favor da marcação mínima.
- **URL externa de vídeo (YouTube).** Não permite medir os 90% assistidos do mesmo jeito e exige abrir a CSP. Fica para depois.

## Consequences

- Novos tipos de bloco entram sem migração: acrescentar no contrato (e copiar), no validador, no `documentoParaAluno`, no player e no editor.
- Aulas antigas seguem nos players atuais até o script de conversão marcar `formato_conteudo = 'blocos'`. `pages` e `content_url` não são apagados, então voltar uma aula é trocar essa coluna.
