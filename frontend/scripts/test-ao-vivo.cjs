// Regras de exibição do modo ao vivo (código, feedback e volta segura).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { test } = require('node:test');

function load(relative) {
  const source = fs.readFileSync(path.join(__dirname, '..', relative), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const module = { exports: {} };
  vm.runInNewContext(compiled.outputText, { module, exports: module.exports, Math, Number, String, RegExp });
  return module.exports;
}

const modelo = load('src/components/aoVivo/aoVivoModel.ts');

test('código: só 6 dígitos, mesmo colado com espaço ou traço', () => {
  assert.equal(modelo.limparCodigo(' 482-913 '), '482913');
  assert.equal(modelo.limparCodigo('12345678'), '123456');
  assert.equal(modelo.codigoCompleto('482913'), true);
  assert.equal(modelo.codigoCompleto('48291'), false);
  assert.equal(modelo.codigoEspacado('482913'), '482 913');
});

test('feedback do aluno é sempre positivo e só depois do fechamento', () => {
  assert.equal(modelo.feedbackDoAluno(null), null);
  assert.equal(modelo.feedbackDoAluno({ acertei: true, alternativa: 1, pontos: 875 }).tom, 'acerto');
  assert.match(modelo.feedbackDoAluno({ acertei: true, alternativa: 1, pontos: 875 }).texto, /875 pontos/);
  assert.equal(modelo.feedbackDoAluno({ acertei: false, alternativa: 0, pontos: 0 }).titulo, 'Quase!');
  assert.equal(modelo.feedbackDoAluno({ acertei: false, alternativa: null, pontos: 0 }).tom, 'sem-resposta');
});

test('posição e barras', () => {
  assert.equal(modelo.rotuloDaPosicao(2, 18), '2º lugar de 18');
  assert.equal(modelo.rotuloDaPosicao(null, 0), 'Sem posição ainda');
  assert.equal(modelo.larguraDaBarra(3, [3, 6, 0]), 50);
  assert.equal(modelo.larguraDaBarra(0, [0, 0]), 0);
  assert.equal(modelo.segundosDe(19_001), 20);
  assert.equal(modelo.segundosDe(-5), 0);
  assert.equal(modelo.percentualDeAcerto(2, 3), 67);
});

test('volta da apresentação aceita só caminhos do console', () => {
  assert.equal(modelo.voltaSegura('/admin/turmas/7/ao-vivo'), '/admin/turmas/7/ao-vivo');
  assert.equal(modelo.voltaSegura('/admin/empresas/2/turmas/7/ao-vivo'), '/admin/empresas/2/turmas/7/ao-vivo');
  assert.equal(modelo.voltaSegura('https://evil.example/admin'), null);
  assert.equal(modelo.voltaSegura('//evil.example'), null);
  assert.equal(modelo.voltaSegura('/admin/../x'), null);
  assert.equal(modelo.voltaSegura(null), null);
});

test('fonte do select e quantidades', () => {
  assert.equal(modelo.valorDaFonte('aula', 12), 'aula:12');
  assert.deepEqual({ ...modelo.lerFonte('banco:3') }, { fonte: 'banco', fonte_id: 3 });
  assert.equal(modelo.lerFonte('banco:0'), null);
  assert.equal(modelo.lerFonte('outra:3'), null);
  assert.equal(modelo.lerFonte(''), null);
  assert.deepEqual([...modelo.quantidadesPossiveis(4, 15)], [1, 2, 3, 4]);
  assert.equal(modelo.quantidadesPossiveis(40, 15).length, 15);
  assert.equal(modelo.quantidadesPossiveis(0, 15).length, 0);
  assert.equal(modelo.rotuloDaFase('lobby'), 'Esperando alunos');
  assert.equal(modelo.rotaDaApresentacao('ab-12', '/admin/turmas/7/ao-vivo'), '/admin/ao-vivo/ab-12?volta=%2Fadmin%2Fturmas%2F7%2Fao-vivo');
});
