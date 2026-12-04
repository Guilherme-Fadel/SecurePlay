const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { load } = require("./helpers/react-hooks.cjs");

const raiz = path.join(__dirname, "../..");
const texto = load("src/lib/aulaDocumento/textoRico.ts", {});
const { TextoRico } = load("src/components/shared/TextoRico.tsx", {
  react: React,
  "@/lib/aulaDocumento/textoRico": texto,
});
const plain = (value) => JSON.parse(JSON.stringify(value));
const html = (valor) => renderToStaticMarkup(React.createElement(TextoRico, { texto: valor }));

test("o contrato do front é cópia idêntica do contrato do backend", () => {
  const back = fs.readFileSync(path.join(raiz, "backend/src/conteudo/aula-documento/aula-documento.contrato.ts"), "utf8");
  const front = fs.readFileSync(path.join(raiz, "frontend/src/lib/aulaDocumento/contrato.ts"), "utf8");
  assert.equal(front, back, "Copie backend/src/conteudo/aula-documento/aula-documento.contrato.ts para frontend/src/lib/aulaDocumento/contrato.ts");
});

test("parágrafos, listas, negrito e itálico", () => {
  assert.deepEqual(plain(texto.lerTextoRico("Um **forte** e *leve*.\n\n- a\n- b\nfim")), [
    { tipo: "paragrafo", trechos: [
      { texto: "Um ", negrito: false, italico: false },
      { texto: "forte", negrito: true, italico: false },
      { texto: " e ", negrito: false, italico: false },
      { texto: "leve", negrito: false, italico: true },
      { texto: ".", negrito: false, italico: false },
    ] },
    { tipo: "lista", itens: [[{ texto: "a", negrito: false, italico: false }], [{ texto: "b", negrito: false, italico: false }]] },
    { tipo: "paragrafo", trechos: [{ texto: "fim", negrito: false, italico: false }] },
  ]);
});

test("marcas sem par e asteriscos soltos ficam como texto", () => {
  assert.equal(html("2 * 3 = 6 e **aberto"), "<div><p>2 * 3 = 6 e **aberto</p></div>");
});

test("HTML e scripts aparecem escapados, nunca como elementos", () => {
  const saida = html('<script>alert(1)</script> **<img src=x onerror=alert(1)>**\n\n- <a href="javascript:alert(1)">x</a>');
  assert.ok(!/<script|<img|<a /i.test(saida), saida);
  assert.match(saida, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(saida, /<strong>&lt;img src=x onerror=alert\(1\)&gt;<\/strong>/);
  // Nenhuma tag real com atributo: tudo que parece atributo está dentro de texto escapado.
  assert.doesNotMatch(saida, /<[a-z]+\s/i);
});

test("só gera as tags permitidas", () => {
  const saida = html("a **b** *c*\n\n- d");
  const tags = [...saida.matchAll(/<\/?([a-z]+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(tags)].sort(), ["div", "em", "li", "p", "strong", "ul"]);
});

test("entrada que não é texto vira vazio", () => {
  assert.deepEqual(plain(texto.lerTextoRico(null)), []);
  assert.deepEqual(plain(texto.lerTextoRico({ toString: () => "<b>" })), []);
});

const { urlSegura } = load("src/lib/aulaDocumento/urlSegura.ts", {}, { URL });

test("urlSegura só deixa passar https (e http local)", () => {
  assert.equal(urlSegura("https://bucket.s3.amazonaws.com/a.mp4?X-Amz=1"), "https://bucket.s3.amazonaws.com/a.mp4?X-Amz=1");
  assert.equal(urlSegura("http://localhost:9000/a.png"), "http://localhost:9000/a.png");
  for (const ruim of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<script>", "http://evil.example/a.png", "//evil.example/a.png", "/relativo.png", "", null, undefined, 42]) {
    assert.equal(urlSegura(ruim), null, String(ruim));
  }
});

test("vídeo conta só o que foi tocado, não o pulo", () => {
  const { fracaoAssistida } = load("src/components/sections/HomePage/Conteudos/blocos/BlocoVideoAula.tsx", {
    react: React,
    "@/lib/aulaDocumento/urlSegura": { urlSegura },
  });
  const faixas = (trechos) => ({ length: trechos.length, start: (i) => trechos[i][0], end: (i) => trechos[i][1] });
  assert.equal(fracaoAssistida({ duration: 100, played: faixas([[0, 10], [95, 100]]) }), 0.15);
  assert.equal(fracaoAssistida({ duration: 100, played: faixas([[0, 91]]) }), 0.91);
  assert.equal(fracaoAssistida({ duration: NaN, played: faixas([]) }), 0);
});

const contrato = load("src/lib/aulaDocumento/contrato.ts", {});
const ed = load("src/components/admin/aulas/documentoEditor.ts", { "@/lib/aulaDocumento/contrato": contrato }, { TextEncoder });
const ID_VALIDO = /^[a-z0-9][a-z0-9-]{0,31}$/;

test("editor: novoId gera ids válidos e livres no documento", () => {
  const usados = new Set(["entenda", "entenda-2"]);
  assert.equal(ed.novoId("Entenda", usados), "entenda-3");
  assert.equal(ed.novoId("Situação real!", new Set()), "situacao-real");
  assert.equal(ed.novoId("<script>", new Set()), "script");
  assert.equal(ed.novoId("***", new Set()), "item");
  const longo = ed.novoId("x".repeat(80), new Set());
  assert.match(longo, ID_VALIDO);
});

test("editor: blocos e etapas novos usam ids únicos no documento", () => {
  const doc = { schema: 1, etapas: [ed.novaEtapa("entenda", new Set())], quiz: [] };
  const segunda = ed.novaEtapa("entenda", ed.idsDoDocumento(doc));
  doc.etapas.push(segunda);
  doc.quiz.push(ed.novaPergunta(ed.idsDoDocumento(doc)));
  const ids = [...ed.idsDoDocumento(doc)];
  assert.equal(ids.length, new Set(ids).size);
  ids.forEach((id) => assert.match(id, ID_VALIDO));
  for (const tipo of contrato.TIPOS_BLOCO) assert.equal(ed.novoBloco(tipo, "b").tipo, tipo);
});

test("editor: mover, remover alternativa e descrever caminho", () => {
  assert.deepEqual(plain(ed.mover(["a", "b", "c"], 0, 2)), ["b", "c", "a"]);
  assert.deepEqual(plain(ed.mover(["a", "b"], 0, 5)), ["a", "b"]);
  const p = { id: "q", pergunta: "?", alternativas: ["a", "b", "c"], correta: 2, explicacao: "" };
  assert.equal(ed.removerAlternativa(p, 0).correta, 1);
  assert.equal(ed.removerAlternativa(p, 2).correta, 0);
  const doc = { schema: 1, etapas: [{ id: "e", papel: "situacao", rotulo: "Situação", titulo: "", blocos: [{ id: "b", tipo: "imagem", arquivo: null, alt: "", legenda: "" }] }], quiz: [] };
  assert.equal(ed.descreverCaminho("etapas[0].blocos[0].alt", doc), "Etapa 1 · Situação · bloco 1 (Imagem)");
  assert.equal(ed.descreverCaminho("quiz[1].alternativas[0]", doc), "Quiz · pergunta 2 · alternativa 1");
  assert.equal(ed.etapaDoCaminho("etapas[3].titulo"), 3);
  assert.equal(ed.etapaDoCaminho("quiz[0]"), null);
});

test("editor: rotas do construtor", () => {
  const { rotaDoEditor, aulaPath } = load("src/components/admin/aulas/aulasRotas.ts", {});
  assert.deepEqual(plain(rotaDoEditor("/admin/aulas/12/quiz")), { aulaId: 12, passo: "quiz" });
  assert.deepEqual(plain(rotaDoEditor("/admin/aulas/7")), { aulaId: 7, passo: "conteudo" });
  assert.equal(rotaDoEditor("/admin/aulas"), null);
  assert.equal(rotaDoEditor("/admin/aulas/0/quiz"), null);
  assert.equal(rotaDoEditor("/admin/aulas/3/../x"), null);
  assert.equal(aulaPath(4, "publicar"), "/admin/aulas/4/publicar");
});

test("rotas dos módulos", () => {
  const { rotaDosModulos, moduloPath } = load("src/components/admin/aulas/aulasRotas.ts", {});
  assert.deepEqual(plain(rotaDosModulos("/admin/modulos")), { tipo: "lista" });
  assert.deepEqual(plain(rotaDosModulos("/admin/modulos/novo")), { tipo: "novo" });
  assert.deepEqual(plain(rotaDosModulos("/admin/modulos/7")), { tipo: "modulo", moduloId: 7, aba: "aulas" });
  assert.deepEqual(plain(rotaDosModulos("/admin/modulos/7/dados")), { tipo: "modulo", moduloId: 7, aba: "dados" });
  assert.equal(rotaDosModulos("/admin/modulos/0"), null);
  assert.equal(rotaDosModulos("/admin/modulos/7/x"), null);
  assert.equal(moduloPath(3, "dados"), "/admin/modulos/3/dados");
});
