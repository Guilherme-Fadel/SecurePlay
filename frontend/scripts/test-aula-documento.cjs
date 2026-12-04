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
