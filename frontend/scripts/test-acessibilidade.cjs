const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const { load, hooks, settle, deferred } = require("./helpers/react-hooks.cjs");

const a11y = load("src/lib/acessibilidade.ts", {});
const voz = load("src/lib/leituraVoz.ts", {});
const plain = (value) => JSON.parse(JSON.stringify(value));

function memoria(inicial = {}) {
  const dados = new Map(Object.entries(inicial));
  return {
    dados,
    getItem: (k) => (dados.has(k) ? dados.get(k) : null),
    setItem: (k, v) => dados.set(k, String(v)),
    removeItem: (k) => dados.delete(k),
  };
}

function raizFalsa() {
  const attrs = new Map();
  return {
    attrs,
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
  };
}

const TUDO = { texto: 2, alto_contraste: true, menos_animacoes: true, fonte_leitura: true, leitura_voz: true };

test("normaliza qualquer entrada para um conjunto válido", () => {
  assert.deepEqual(plain(a11y.normalizarPreferencias(null)), plain(a11y.PREFERENCIAS_PADRAO));
  assert.deepEqual(plain(a11y.normalizarPreferencias(TUDO)), TUDO);
  const sujo = a11y.normalizarPreferencias({ texto: 7, alto_contraste: "sim", leitura_voz: 1, extra: true });
  assert.deepEqual(plain(sujo), plain(a11y.PREFERENCIAS_PADRAO));
  assert.equal(a11y.normalizarPreferencias({ texto: "1" }).texto, 1);
});

test("espelho local: grava, lê e remove a chave no padrão; JSON quebrado volta ao padrão", () => {
  const storage = memoria();
  a11y.gravarPreferenciasLocais(storage, { ...a11y.PREFERENCIAS_PADRAO, alto_contraste: true });
  assert.equal(JSON.parse(storage.getItem(a11y.A11Y_STORAGE_KEY)).alto_contraste, true);
  assert.equal(a11y.lerPreferenciasLocais(storage).alto_contraste, true);
  a11y.gravarPreferenciasLocais(storage, { ...a11y.PREFERENCIAS_PADRAO });
  assert.equal(storage.dados.has(a11y.A11Y_STORAGE_KEY), false);
  const quebrado = memoria({ [a11y.A11Y_STORAGE_KEY]: "{nada" });
  assert.deepEqual(plain(a11y.lerPreferenciasLocais(quebrado)), plain(a11y.PREFERENCIAS_PADRAO));
  const semArmazenamento = { getItem() { throw new Error("bloqueado"); }, setItem() { throw new Error("bloqueado"); }, removeItem() {} };
  assert.doesNotThrow(() => a11y.gravarPreferenciasLocais(semArmazenamento, TUDO));
  assert.deepEqual(plain(a11y.lerPreferenciasLocais(semArmazenamento)), plain(a11y.PREFERENCIAS_PADRAO));
});

test("aplica e remove os atributos do <html>", () => {
  const raiz = raizFalsa();
  a11y.aplicarNoRoot(raiz, TUDO);
  assert.deepEqual(Object.fromEntries(raiz.attrs), {
    "data-a11y-texto": "2",
    "data-a11y-contraste": "alto",
    "data-a11y-movimento": "reduzido",
    "data-a11y-fonte": "leitura",
    "data-a11y-voz": "ligada",
  });
  a11y.aplicarNoRoot(raiz, { ...a11y.PREFERENCIAS_PADRAO, texto: 1 });
  assert.deepEqual(Object.fromEntries(raiz.attrs), { "data-a11y-texto": "1" });
  a11y.aplicarNoRoot(raiz, a11y.PREFERENCIAS_PADRAO);
  assert.equal(raiz.attrs.size, 0);
});

test("o script do index.html aplica os mesmos atributos antes da pintura", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const casos = [TUDO, { ...a11y.PREFERENCIAS_PADRAO, texto: 1, leitura_voz: true }, a11y.PREFERENCIAS_PADRAO];
  for (const prefs of casos) {
    const storage = memoria();
    a11y.gravarPreferenciasLocais(storage, prefs);
    const raiz = raizFalsa();
    vm.runInNewContext(script, { localStorage: storage, document: { documentElement: raiz }, window: { location: { pathname: "/aprender" } } });
    const esperado = raizFalsa();
    a11y.aplicarNoRoot(esperado, prefs);
    assert.deepEqual(Object.fromEntries(raiz.attrs), Object.fromEntries(esperado.attrs));
  }
  // Valor adulterado no armazenamento não vira atributo arbitrário.
  const raiz = raizFalsa();
  vm.runInNewContext(script, {
    localStorage: memoria({ [a11y.A11Y_STORAGE_KEY]: JSON.stringify({ texto: "9\" onload=\"x", alto_contraste: "sim" }) }),
    document: { documentElement: raiz },
    window: { location: { pathname: "/" } },
  });
  assert.equal(raiz.attrs.size, 0);
});

test("divide o texto em frases com a posição de cada uma", () => {
  const texto = "Oi! Nunca passe sua senha.  E se alguém pedir? Conte para um adulto";
  const frases = plain(voz.dividirFrases(texto));
  assert.deepEqual(frases.map((f) => f.texto), ["Oi!", "Nunca passe sua senha.", "E se alguém pedir?", "Conte para um adulto"]);
  for (const f of frases) assert.equal(texto.slice(f.inicio, f.fim), f.texto);
  assert.deepEqual(plain(voz.dividirFrases("   ")), []);
});

test("frases muito longas quebram nas vírgulas sem passar do limite", () => {
  const parte = "uma parte da frase com bastante texto para ler";
  const texto = Array.from({ length: 10 }, () => parte).join(", ") + ".";
  const frases = voz.dividirFrases(texto);
  assert.ok(frases.length > 1);
  for (const f of frases) {
    assert.ok(f.texto.length <= 220, f.texto.length);
    assert.equal(texto.slice(f.inicio, f.fim), f.texto);
  }
});

test("o prefixo é dito só na primeira frase e não entra no destaque", () => {
  const trechos = voz.trechosDoTexto("Clique no link. Depois responda.", null, "Alternativa A.");
  assert.deepEqual(plain(trechos.map((t) => t.fala)), ["Alternativa A. Clique no link.", "Depois responda."]);
  assert.deepEqual([trechos[0].inicio, trechos[0].fim], [0, 15]);
});

test("escolhe a voz pt-BR (local primeiro), depois outro português", () => {
  const vozes = [{ lang: "en-US" }, { lang: "pt-PT" }, { lang: "pt-BR", localService: false, name: "rede" }, { lang: "pt_BR", localService: true, name: "local" }];
  assert.equal(voz.escolherVoz(vozes).name, "local");
  assert.equal(voz.escolherVoz([{ lang: "en-US" }, { lang: "pt-PT", name: "pt" }]).name, "pt");
  assert.equal(voz.escolherVoz([{ lang: "en-US" }]), null);
});

function sinteseFalsa() {
  const faladas = [];
  return {
    faladas,
    synth: {
      speak: (fala) => faladas.push(fala),
      cancel: () => { faladas.cancelamentos = (faladas.cancelamentos ?? 0) + 1; },
      getVoices: () => [{ lang: "pt-BR", localService: true }],
    },
    criarFala: (texto) => ({ texto, lang: "", rate: 1, voice: null, onend: null, onerror: null }),
  };
}

test("o leitor fala frase por frase, destaca cada uma e termina sozinho", () => {
  const sintese = sinteseFalsa();
  const destaques = [];
  const leitor = voz.criarLeitor({ ...sintese, destacar: (t) => destaques.push(t && t.fala) });
  let avisos = 0;
  leitor.assinar(() => { avisos += 1; });
  leitor.falar("b1", voz.trechosDoTexto("Primeira. Segunda.", null));
  assert.equal(leitor.ativo(), "b1");
  assert.equal(sintese.faladas.length, 1);
  assert.equal(sintese.faladas[0].lang, "pt-BR");
  assert.equal(sintese.faladas[0].voice.lang, "pt-BR");
  sintese.faladas[0].onend();
  assert.deepEqual(sintese.faladas.map((f) => f.texto), ["Primeira.", "Segunda."]);
  sintese.faladas[1].onend();
  assert.equal(leitor.ativo(), null);
  // O primeiro null é o parar() que antecede toda leitura (limpa um destaque antigo).
  assert.deepEqual(destaques, [null, "Primeira.", "Segunda.", null]);
  assert.ok(avisos >= 2);
});

test("parar ou outro botão invalida as falas pendentes; erro encerra", () => {
  const sintese = sinteseFalsa();
  const leitor = voz.criarLeitor(sintese);
  leitor.falar("b1", voz.trechosDoTexto("Um. Dois. Três.", null));
  const primeira = sintese.faladas[0];
  leitor.falar("b2", voz.trechosDoTexto("Outro texto.", null));
  assert.equal(leitor.ativo(), "b2");
  primeira.onend(); // chega atrasado do cancel(): não continua a leitura antiga
  assert.deepEqual(sintese.faladas.map((f) => f.texto), ["Um.", "Outro texto."]);
  sintese.faladas[1].onerror({ error: "interrupted" });
  assert.equal(leitor.ativo(), "b2");
  sintese.faladas[1].onerror({ error: "synthesis-failed" });
  assert.equal(leitor.ativo(), null);
  leitor.falar("b3", voz.trechosDoTexto("Mais um.", null));
  leitor.parar();
  assert.equal(leitor.ativo(), null);
  sintese.faladas[2].onend();
  assert.equal(sintese.faladas.length, 3);
  leitor.falar("b4", []);
  assert.equal(leitor.ativo(), null);
});

function carregarHook({ storage, servidor }) {
  const h = hooks();
  const raiz = raizFalsa();
  const lib = load("src/lib/acessibilidade.ts", {});
  const mod = load("src/hooks/useAcessibilidadePreferencias.ts", {
    react: h.react,
    "@/lib/acessibilidade": lib,
    "@/services/acessibilidade": servidor,
  }, { window: { localStorage: storage }, document: { documentElement: raiz } });
  return { h, raiz, mod };
}

test("hook: aplica o espelho local, troca pelo servidor na sessão e grava as mudanças", async () => {
  const storage = memoria();
  a11y.gravarPreferenciasLocais(storage, { ...a11y.PREFERENCIAS_PADRAO, texto: 1 });
  const enviados = [];
  const servidor = {
    obterAcessibilidade: async () => ({ ...a11y.PREFERENCIAS_PADRAO, alto_contraste: true }),
    salvarAcessibilidade: async (prefs) => { enviados.push(plain(prefs)); return prefs; },
  };
  const { h, raiz, mod } = carregarHook({ storage, servidor });
  let props = { status: "loading", userId: null };
  const render = () => h.render(() => mod.useAcessibilidadePreferencias(props));
  let r = render();
  assert.equal(r.prefs.texto, 1);
  assert.equal(raiz.attrs.get("data-a11y-texto"), "1");

  props = { status: "authenticated", userId: 7 };
  render();
  await settle();
  r = render();
  assert.equal(r.prefs.alto_contraste, true);
  assert.equal(r.prefs.texto, 0);
  assert.equal(raiz.attrs.get("data-a11y-contraste"), "alto");
  assert.equal(raiz.attrs.has("data-a11y-texto"), false);

  assert.equal(await r.atualizar({ leitura_voz: true }), true);
  r = render();
  assert.equal(r.prefs.leitura_voz, true);
  assert.deepEqual(enviados, [{ ...plain(a11y.PREFERENCIAS_PADRAO), alto_contraste: true, leitura_voz: true }]);
  assert.equal(JSON.parse(storage.getItem(a11y.A11Y_STORAGE_KEY)).leitura_voz, true);

  // Sair da conta volta ao padrão para o próximo aluno do computador.
  props = { status: "unauthenticated", userId: null };
  r = render();
  r = render();
  assert.deepEqual(plain(r.prefs), plain(a11y.PREFERENCIAS_PADRAO));
  assert.equal(storage.dados.has(a11y.A11Y_STORAGE_KEY), false);
  assert.equal(raiz.attrs.size, 0);
  h.unmount();
});

test("hook: mudança feita antes da resposta do servidor não é desfeita; falha devolve false", async () => {
  const resposta = deferred();
  let falhar = false;
  const servidor = {
    obterAcessibilidade: () => resposta.promise,
    salvarAcessibilidade: async (prefs) => { if (falhar) throw new Error("rede"); return prefs; },
  };
  const { h, mod } = carregarHook({ storage: memoria(), servidor });
  const props = { status: "authenticated", userId: 7 };
  const render = () => h.render(() => mod.useAcessibilidadePreferencias(props));
  let r = render();
  await r.atualizar({ texto: 2 });
  resposta.resolve({ ...a11y.PREFERENCIAS_PADRAO });
  await settle();
  r = render();
  assert.equal(r.prefs.texto, 2);
  falhar = true;
  assert.equal(await r.atualizar({ fonte_leitura: true }), false);
  r = render();
  // Continua valendo neste aparelho; a tela avisa que não salvou na conta.
  assert.equal(r.prefs.fonte_leitura, true);
  h.unmount();
});

test("sem sessão a mudança vale só no aparelho, sem chamar o servidor", async () => {
  let chamadas = 0;
  const servidor = {
    obterAcessibilidade: async () => { chamadas += 1; return a11y.PREFERENCIAS_PADRAO; },
    salvarAcessibilidade: async (prefs) => { chamadas += 1; return prefs; },
  };
  const storage = memoria();
  const { h, mod } = carregarHook({ storage, servidor });
  const r = h.render(() => mod.useAcessibilidadePreferencias({ status: "unauthenticated", userId: null }));
  assert.equal(await r.atualizar({ menos_animacoes: true }), true);
  assert.equal(chamadas, 0);
  assert.equal(JSON.parse(storage.getItem(a11y.A11Y_STORAGE_KEY)).menos_animacoes, true);
  h.unmount();
});

test("segurança: a leitura não usa innerHTML nem dangerouslySetInnerHTML", () => {
  for (const arquivo of ["src/lib/leituraVoz.ts", "src/components/shared/OuvirButton.tsx"]) {
    const fonte = fs.readFileSync(path.join(__dirname, "..", arquivo), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.doesNotMatch(fonte, /innerHTML|dangerouslySetInnerHTML|insertAdjacentHTML/);
  }
});
