// Horário de Brasília e textos de bloqueio das turmas, sem depender do fuso da máquina.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { test } = require('node:test');

const modules = new Map();
function load(relative) {
  if (modules.has(relative)) return modules.get(relative);
  const source = fs.readFileSync(path.join(__dirname, '..', relative), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const module = { exports: {} };
  vm.runInNewContext(compiled.outputText, { module, exports: module.exports, Date, Number, String, Math, RegExp, Error, require: (name) => {
    if (name === '@/lib/brasiliaTime') return load('src/lib/brasiliaTime.ts');
    if (name === '@/lib/papeis') return load('src/lib/papeis.ts');
    throw new Error(`Import inesperado: ${name}`);
  } });
  modules.set(relative, module.exports);
  return module.exports;
}

for (const fuso of ['America/New_York', 'Asia/Tokyo', 'America/Sao_Paulo']) {
  test(`horário de Brasília independe do fuso do navegador (${fuso})`, () => {
    const anterior = process.env.TZ;
    process.env.TZ = fuso;
    try {
      const { brasiliaLocalToIso, isoToBrasiliaLocal, formatarAbertura } = load('src/lib/brasiliaTime.ts');
      assert.equal(brasiliaLocalToIso('2026-11-18T08:00'), '2026-11-18T08:00:00-03:00');
      assert.equal(isoToBrasiliaLocal('2026-11-18T11:00:00Z'), '2026-11-18T08:00');
      assert.equal(isoToBrasiliaLocal('2026-11-18T08:00:00-03:00'), '2026-11-18T08:00');
      assert.equal(formatarAbertura('2026-11-18T08:00:00-03:00'), '18/11 às 8h');
      assert.equal(formatarAbertura('2026-11-18T08:30:00-03:00'), '18/11 às 8h30');
      assert.equal(formatarAbertura('2026-12-01T02:05:00Z'), '30/11 às 23h05');
    } finally {
      if (anterior === undefined) delete process.env.TZ;
      else process.env.TZ = anterior;
    }
  });
}

test('recusa horário em formato inesperado', () => {
  const { brasiliaLocalToIso } = load('src/lib/brasiliaTime.ts');
  assert.throws(() => brasiliaLocalToIso('18/11/2026 08:00'));
  assert.throws(() => brasiliaLocalToIso(''));
});

test('texto de bloqueio por motivo', () => {
  const { textoDeBloqueio } = load('src/components/sections/HomePage/Conteudos/lockCopy.ts');
  assert.equal(textoDeBloqueio('scheduled', '2026-11-18T08:00:00-03:00'), 'Abre em 18/11 às 8h');
  assert.equal(textoDeBloqueio('awaiting_teacher', null), 'Aguardando o professor');
  assert.equal(textoDeBloqueio('outside_journey', null), 'Fora da jornada da turma');
  assert.equal(textoDeBloqueio('sequence', null), 'Conclua as aulas anteriores para liberar esta aula.');
  assert.equal(textoDeBloqueio(null, null, 'conclua o módulo anterior para liberar'), 'conclua o módulo anterior para liberar');
  assert.equal(textoDeBloqueio('scheduled', null), 'Conclua as aulas anteriores para liberar esta aula.');
});

function carregarHookJornada() {
  const chamadas = { invalidate: [], toast: [], eventos: [] };
  const ouvintes = new Map();
  const janela = {
    addEventListener(nome, fn) { ouvintes.set(nome, [...(ouvintes.get(nome) ?? []), fn]); },
    removeEventListener(nome, fn) { ouvintes.set(nome, (ouvintes.get(nome) ?? []).filter((item) => item !== fn)); },
    dispatchEvent(evento) { chamadas.eventos.push(evento.type); for (const fn of ouvintes.get(evento.type) ?? []) fn(evento); return true; },
  };
  const limpezas = [];
  const source = fs.readFileSync(path.join(__dirname, '..', 'src/hooks/useJornadaAtualizada.ts'), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const module = { exports: {} };
  vm.runInNewContext(compiled.outputText, {
    module, exports: module.exports, window: janela,
    document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} },
    CustomEvent: class { constructor(type) { this.type = type; } },
    require: (name) => {
      if (name === 'react') return { useEffect: (fn) => { const limpar = fn(); if (limpar) limpezas.push(limpar); } };
      if (name === 'sonner') return { toast: (texto) => chamadas.toast.push(texto) };
      if (name === '@/lib/queryCache') return { invalidate: (chave) => chamadas.invalidate.push(chave) };
      throw new Error(`Import inesperado: ${name}`);
    },
  });
  return { hook: module.exports, chamadas, janela, limpezas };
}

function socketFalso() {
  const ouvintes = new Map();
  return {
    ouvintes,
    on(nome, fn) { ouvintes.set(nome, fn); },
    off(nome, fn) { if (ouvintes.get(nome) === fn) ouvintes.delete(nome); },
  };
}

test('aviso de jornada recarrega a trilha, avisa o módulo aberto e anuncia cada aula aberta', () => {
  const { hook, chamadas, limpezas } = carregarHookJornada();
  const socket = socketFalso();
  hook.useJornadaAtualizada(socket, true);
  socket.ouvintes.get('jornada-atualizada')({ turmaId: 4, aulasAbertas: [{ id: 11, titulo: 'Senhas fortes' }, { id: 12, titulo: 'Frase-senha' }] });
  assert.deepEqual([...chamadas.invalidate], ['conteudoModulos', 'dashboardJourney']);
  assert.deepEqual([...chamadas.eventos], ['secureplay:jornada-atualizada']);
  assert.deepEqual([...chamadas.toast], ['Nova aula aberta: Senhas fortes', 'Nova aula aberta: Frase-senha']);
  limpezas.forEach((limpar) => limpar());
  assert.equal(socket.ouvintes.has('jornada-atualizada'), false);
});

test('fora do papel de aluno o aviso de jornada não é escutado', () => {
  const { hook } = carregarHookJornada();
  const socket = socketFalso();
  hook.useJornadaAtualizada(socket, false);
  assert.equal(socket.ouvintes.size, 0);
});

test('módulo aberto recarrega quando a jornada da turma muda', () => {
  const { hook, janela, limpezas } = carregarHookJornada();
  let recargas = 0;
  hook.useAoAtualizarJornada(() => { recargas += 1; }, true);
  janela.dispatchEvent({ type: 'secureplay:jornada-atualizada' });
  assert.equal(recargas, 1);
  limpezas.forEach((limpar) => limpar());
  janela.dispatchEvent({ type: 'secureplay:jornada-atualizada' });
  assert.equal(recargas, 1);
});

function carregarServicoTurmas() {
  const invalidacoes = [];
  const chamadas = [];
  const source = fs.readFileSync(path.join(__dirname, '..', 'src/services/turmas.ts'), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const module = { exports: {} };
  const resposta = async () => ({ data: { modulos: [], abertasEmCascata: [] } });
  vm.runInNewContext(compiled.outputText, { module, exports: module.exports, require: (name) => {
    if (name === '@/lib/adminCache') return { invalidateAdminResources: (empresaId, ...recursos) => invalidacoes.push([empresaId, ...recursos]) };
    if (name === './api') return { api: { get: resposta, put: async (url, corpo) => { chamadas.push(['PUT', url, corpo]); return resposta(); }, post: resposta, delete: resposta } };
    if (name === './exportacao') return { baixarCsv: async (caminho, params) => { chamadas.push(['CSV', caminho, params]); } };
    throw new Error(`Import inesperado: ${name}`);
  } });
  return { servico: module.exports, invalidacoes, chamadas };
}

test('mudar a jornada invalida a lista de turmas do escopo (próxima abertura)', async () => {
  const { servico, invalidacoes } = carregarServicoTurmas();
  await servico.salvarModulosJornada(3, [1, 2], 9);
  await servico.definirAberturaAula(3, 5, { modo: 'agora' }, 9);
  await servico.cancelarAberturaAula(3, 5);
  assert.equal(invalidacoes.length, 3);
  assert.deepEqual(invalidacoes.map((chamada) => [chamada[0], chamada.includes('classes')]), [[9, true], [9, true], [undefined, true]]);
});

test('nível dos jogos (J8): trava pela rota da turma e invalida a lista do escopo', async () => {
  const { servico, invalidacoes, chamadas } = carregarServicoTurmas();
  await servico.definirNiveisJogos(3, { nivel_jogos: null, niveis_jogos: { termotech: 1, 'quiz-relampago': null } }, 9);
  assert.deepEqual(chamadas, [['PUT', '/turmas/3/jogos/nivel', { nivel_jogos: null, niveis_jogos: { termotech: 1, 'quiz-relampago': null } }]]);
  assert.deepEqual(invalidacoes.map((chamada) => [chamada[0], chamada.includes('classes')]), [[9, true]]);
});

test('409 em "Abrir agora": aula já aberta vira aviso; outra recusa mostra a mensagem do backend', () => {
  const { resultadoDoConflito } = load('src/components/admin/turmas/jornadaConflito.ts');
  const jornada = (estado) => ({ modulos: [{ aulas: [{ aula_id: 5, titulo: 'Senhas', estado }] }] });
  assert.deepEqual({ ...resultadoDoConflito(jornada('aberta'), 5, 'Senhas', 'Esta aula já está aberta') }, { aviso: 'Senhas já estava aberta.' });
  assert.deepEqual({ ...resultadoDoConflito(jornada('fechada'), 5, 'Senhas', 'Turma arquivada') }, { erro: 'Turma arquivada' });
  assert.deepEqual({ ...resultadoDoConflito({ modulos: [] }, 5, 'Senhas', 'Turma arquivada') }, { erro: 'Turma arquivada' });
});

test('professor é gestão no Perfil: nome do cadastro e rótulo próprio, sem apelido de aluno', () => {
  const { isManagementRole, roleLabel } = load('src/components/sections/HomePage/Perfil/profileModel.ts');
  assert.equal(isManagementRole('teacher'), true);
  assert.equal(roleLabel('teacher'), 'Professor');
  assert.equal(isManagementRole('user'), false);
});

test('formulário do aviso da turma espelha os limites do backend', () => {
  const { validarAviso, resumoDoEnvio } = load('src/components/admin/turmas/avisoTurma.ts');
  const ok = validarAviso('  Prova amanhã  ', ' Tragam o material. ');
  assert.equal(ok.valido, true);
  assert.equal(ok.titulo, 'Prova amanhã');
  assert.equal(ok.mensagem, 'Tragam o material.');
  assert.equal(validarAviso('ab', 'Mensagem').valido, false);
  assert.match(validarAviso('ab', 'Mensagem').erroTitulo, /ao menos 3/);
  assert.equal(validarAviso('  a  ', 'Mensagem').valido, false);
  assert.equal(validarAviso('x'.repeat(101), 'Mensagem').valido, false);
  assert.equal(validarAviso('x'.repeat(100), 'x'.repeat(250)).valido, true);
  assert.match(validarAviso('Aviso', 'x'.repeat(251)).erroMensagem, /no máximo 250/);
  assert.equal(validarAviso('Aviso', '   ').valido, false);
  assert.equal(resumoDoEnvio(1), 'Aviso enviado para 1 aluno.');
  assert.equal(resumoDoEnvio(12), 'Aviso enviado para 12 alunos.');
  assert.match(resumoDoEnvio(0), /Nenhum aluno ativo/);
});

test('nova tarefa: alvo, prazo e início no horário de Brasília', () => {
  const { validarTarefa, prazoPadrao, rotuloStatusNaTurma, percentualFeitas } = load('src/components/admin/turmas/tarefaTurma.ts');
  const agora = new Date('2026-11-18T12:00:00Z'); // 9h em Brasília
  const aulas = [
    { aula_id: 5, titulo: 'Senhas', estado: 'aberta', abre_em: '2026-11-01T11:00:00Z' },
    { aula_id: 6, titulo: 'Frase', estado: 'agendada', abre_em: '2026-11-20T11:00:00Z' },
    { aula_id: 7, titulo: 'Links', estado: 'fechada', abre_em: null },
  ];
  const base = { tipo: 'aula', alvo: '5', titulo: '  ', instrucao: ' Leiam ', inicio: 'agora', comecaLocal: '', prazoLocal: '2026-11-25T18:00' };
  const ok = validarTarefa(base, aulas, agora);
  assert.equal(ok.valido, true);
  assert.deepEqual({ ...ok.payload }, { tipo: 'aula', aula_id: 5, instrucao: 'Leiam', prazo: '2026-11-25T18:00:00-03:00' });
  assert.match(validarTarefa({ ...base, alvo: '7' }, aulas, agora).erros.alvo, /fechada/);
  assert.match(validarTarefa({ ...base, alvo: '6' }, aulas, agora).erros.alvo, /só abre em 20\/11 às 8h/);
  const agendada = validarTarefa({ ...base, alvo: '6', inicio: 'agendar', comecaLocal: '2026-11-20T08:00' }, aulas, agora);
  assert.equal(agendada.valido, true);
  assert.equal(agendada.payload.comeca_em, '2026-11-20T08:00:00-03:00');
  assert.match(validarTarefa({ ...base, alvo: '' }, aulas, agora).erros.alvo, /Escolha uma aula/);
  assert.match(validarTarefa({ ...base, prazoLocal: '2026-11-18T08:00' }, aulas, agora).erros.prazo, /depois do início/);
  assert.match(validarTarefa({ ...base, prazoLocal: '2028-01-01T08:00' }, aulas, agora).erros.prazo, /400 dias/);
  assert.match(validarTarefa({ ...base, instrucao: 'x'.repeat(281) }, aulas, agora).erros.instrucao, /280/);
  assert.equal(validarTarefa({ ...base, instrucao: 'x'.repeat(280) }, aulas, agora).valido, true);
  const jogo = validarTarefa({ ...base, tipo: 'jogo', alvo: 'quiz-relampago', titulo: ' Treino ' }, aulas, agora);
  assert.deepEqual({ ...jogo.payload }, { tipo: 'jogo', game_key: 'quiz-relampago', titulo: 'Treino', instrucao: 'Leiam', prazo: '2026-11-25T18:00:00-03:00' });
  assert.equal(prazoPadrao(agora), '2026-11-25T18:00');
  assert.equal(rotuloStatusNaTurma('no_prazo'), 'No prazo');
  assert.equal(rotuloStatusNaTurma('atrasada'), 'Com atraso');
  assert.equal(rotuloStatusNaTurma('pendente'), 'Não fez');
  assert.equal(percentualFeitas({ no_prazo: 1, atrasadas: 1, total_alunos: 4 }), 50);
  assert.equal(percentualFeitas({ no_prazo: 0, atrasadas: 0, total_alunos: 0 }), 0);
});

test('prazo na home do aluno: hoje, amanhã, em dias e atrasada sem punir', () => {
  const { prazoDoAluno, resumoFeitas } = load('src/components/sections/HomePage/Dashboard/homeTarefasModel.ts');
  const agora = new Date('2026-11-18T12:00:00Z'); // 9h do dia 18 em Brasília
  assert.deepEqual({ ...prazoDoAluno('2026-11-18T21:00:00Z', agora) }, { texto: 'Vence hoje, às 18h', perto: true, atrasada: false });
  // 01h30 UTC do dia 19 ainda é dia 18 em Brasília.
  assert.equal(prazoDoAluno('2026-11-19T01:30:00Z', agora).texto, 'Vence hoje, às 22h30');
  assert.equal(prazoDoAluno('2026-11-19T21:00:00Z', agora).texto, 'Vence amanhã, às 18h');
  assert.deepEqual({ ...prazoDoAluno('2026-11-20T21:00:00Z', agora) }, { texto: 'Vence em 2 dias', perto: false, atrasada: false });
  const atrasada = prazoDoAluno('2026-11-17T21:00:00Z', agora);
  assert.equal(atrasada.atrasada, true);
  assert.match(atrasada.texto, /ainda dá tempo/);
  assert.equal(resumoFeitas(0), null);
  assert.match(resumoFeitas(1), /1 tarefa/);
  assert.match(resumoFeitas(3), /3 tarefas/);
});

test('novo desafio: jogo, semana livre e meta entre 5 e 500', () => {
  const { validarDesafio, semanaPadrao, rotuloDaSemanaOpcao, rotuloDaSemana, erroDaMeta, rotuloSituacaoDesafio, resumoDoProgresso } = load('src/components/admin/turmas/desafioTurma.ts');
  const semanas = [
    { semana_inicio: '2026-12-07', rotulo: '07/12 a 13/12', atual: true, ocupada: true },
    { semana_inicio: '2026-12-14', rotulo: '14/12 a 20/12', atual: false, ocupada: false },
  ];
  assert.equal(semanaPadrao(semanas), '2026-12-14');
  assert.equal(semanaPadrao([]), '');
  const base = { jogo: 'quiz-relampago', semana: '2026-12-14', meta: '40' };
  assert.deepEqual({ ...validarDesafio(base, semanas).payload }, { game_key: 'quiz-relampago', semana_inicio: '2026-12-14', meta: 40 });
  assert.match(validarDesafio({ ...base, jogo: '' }, semanas).erros.jogo, /Escolha um jogo/);
  assert.match(validarDesafio({ ...base, semana: '2026-12-07' }, semanas).erros.semana, /já tem um desafio/);
  assert.match(validarDesafio({ ...base, semana: '2026-12-21' }, semanas).erros.semana, /Escolha a semana/);
  for (const meta of ['4', '501', '', '10.5', '-5', 'abc']) assert.ok(erroDaMeta(meta), meta);
  for (const meta of ['5', '500', ' 40 ']) assert.equal(erroDaMeta(meta), undefined, meta);
  assert.equal(rotuloDaSemanaOpcao(semanas[0], 0), 'Esta semana (07/12 a 13/12) · já tem desafio');
  assert.equal(rotuloDaSemanaOpcao(semanas[1], 1), 'Próxima semana (14/12 a 20/12)');
  assert.equal(rotuloDaSemana('2026-12-28'), '28/12 a 03/01');
  assert.equal(rotuloSituacaoDesafio('concluido'), 'Meta batida');
  assert.equal(rotuloSituacaoDesafio('nao_batido'), 'Meta não batida');
  assert.equal(resumoDoProgresso({ total: 12, meta: 40, alunos_ativos: 20, alunos_que_jogaram: 6 }), '12 de 40 partidas · 6 de 20 alunos jogaram');
  assert.equal(resumoDoProgresso({ total: 12, meta: 40, alunos_ativos: null, alunos_que_jogaram: null }), '12 de 40 partidas');
});

test('desafio na home do aluno: ajuda, meta e prazo com linguagem positiva', () => {
  const { textoDaAjuda, textoDaMeta, textoDoPrazo, textoDasMedalhas } = load('src/components/sections/HomePage/Dashboard/homeDesafioModel.ts');
  assert.match(textoDaAjuda(0, 5), /ajude a turma/);
  assert.equal(textoDaAjuda(1, 5), 'Você ajudou com 1 partida!');
  assert.equal(textoDaAjuda(3, 5), 'Você ajudou com 3 partidas!');
  assert.match(textoDaAjuda(5, 5), /vez dos colegas/);
  assert.equal(textoDaMeta(12, 40, false), 'Faltam 28 partidas para a medalha da turma.');
  assert.equal(textoDaMeta(39, 40, false), 'Falta 1 partida para a medalha da turma.');
  assert.match(textoDaMeta(40, 40, false), /bateu a meta/);
  assert.match(textoDaMeta(10, 40, true), /bateu a meta/);
  const fim = '2026-12-14T03:00:00Z'; // segunda 00:00 em Brasília
  assert.equal(textoDoPrazo(fim, new Date('2026-12-13T12:00:00Z')), 'Hoje é o último dia!');
  // Domingo 23h em Brasília ainda é o último dia.
  assert.equal(textoDoPrazo(fim, new Date('2026-12-14T02:00:00Z')), 'Hoje é o último dia!');
  assert.equal(textoDoPrazo(fim, new Date('2026-12-12T12:00:00Z')), 'Vale até amanhã, domingo.');
  assert.equal(textoDoPrazo(fim, new Date('2026-12-09T12:00:00Z')), 'Vale até domingo (4 dias).');
  assert.equal(textoDasMedalhas(0), null);
  assert.equal(textoDasMedalhas(1), 'A turma já tem 1 medalha.');
  assert.equal(textoDasMedalhas(3), 'A turma já tem 3 medalhas.');
});

test('A7: coordenação e suporte são gestão, com rótulos próprios', () => {
  const { isManagementRole, roleLabel } = load('src/components/sections/HomePage/Perfil/profileModel.ts');
  assert.equal(isManagementRole('coordinator'), true);
  assert.equal(isManagementRole('support'), true);
  assert.equal(roleLabel('coordinator'), 'Coordenação');
  assert.equal(roleLabel('support'), 'Suporte da plataforma');
  const { rotuloDoPapel, ehSomenteLeitura } = load('src/lib/papeis.ts');
  assert.equal(rotuloDoPapel('coordinator'), 'Coordenação');
  assert.equal(rotuloDoPapel('support'), 'Suporte');
  assert.equal(rotuloDoPapel('user'), null);
  assert.equal(rotuloDoPapel('desconhecido'), null);
  assert.equal(ehSomenteLeitura({ role: 'support' }), true);
  assert.equal(ehSomenteLeitura({ role: 'platform_admin' }), false);
});

test('exportação para a escola (R9): rota por formato e parâmetros do período', async () => {
  const { servico, chamadas } = carregarServicoTurmas();
  const { formInicial, validarExportacao } = load('src/components/admin/turmas/exportacaoTurma.ts');
  // 02:00 UTC de 1/12 ainda é 30/11 em Brasília.
  const agora = new Date('2026-12-01T02:00:00Z');
  const inicial = formInicial(agora);
  assert.equal(inicial.de, '2026-11-01');
  assert.equal(inicial.ate, '2026-11-30');
  assert.deepEqual({ ...validarExportacao(inicial, agora).params }, { periodo: 'mes_atual' });
  assert.deepEqual({ ...validarExportacao({ ...inicial, formato: 'moodle', separador: 'ponto-e-virgula', periodo: '30d' }, agora).params }, { periodo: '30d', separador: 'ponto-e-virgula' });
  assert.deepEqual({ ...validarExportacao({ ...inicial, formato: 'frequencia', agrupar: 'mes', periodo: '90d' }, agora).params }, { periodo: '90d', agrupar: 'mes' });
  const personalizado = { ...inicial, periodo: 'personalizado' };
  assert.deepEqual({ ...validarExportacao({ ...personalizado, de: '2025-12-01', ate: '2026-11-30' }, agora).params }, { periodo: 'personalizado', de: '2025-12-01', ate: '2026-11-30' });
  assert.equal(validarExportacao({ ...personalizado, de: '2025-11-29', ate: '2026-11-30' }, agora).erro, 'O período pode ter no máximo 12 meses.');
  assert.equal(validarExportacao({ ...personalizado, de: '2026-11-01', ate: '2026-12-01' }, agora).erro, 'A data final não pode ficar no futuro.');
  assert.equal(validarExportacao({ ...personalizado, de: '2026-11-10', ate: '2026-11-09' }, agora).erro, 'A data inicial precisa ser antes da final.');
  assert.equal(validarExportacao({ ...personalizado, de: '2026-02-30', ate: '2026-11-09' }, agora).erro, 'Informe a data inicial e a final.');
  assert.equal(validarExportacao({ ...personalizado, de: '' }, agora).params, null);
  await servico.exportarParaEscola(3, 'moodle', { periodo: '30d', separador: 'virgula' });
  assert.deepEqual(chamadas, [['CSV', '/turmas/3/exportar/moodle', { periodo: '30d', separador: 'virgula' }]]);
});

test('avisos da Home: só o que tem notificação não lida, na ordem sala, tarefas, desafio', () => {
  const m = load('src/components/sections/HomePage/Dashboard/homeAvisosModel.ts');
  const sala = { id: 's1', codigo: '123456', fonte_titulo: 'Senhas', fase: 'lobby', estou_na_sala: false };
  const desafio = { id: 9, status: 'em_andamento' };
  const dados = { sala, tarefas: [{ id: 1 }, { id: 2 }], desafio };
  const naoLidos = { salas: ['s1'], tarefas: [1, 2, 5], desafios: [9] };
  const novas = m.novidadesDe(dados, naoLidos);
  assert.deepEqual([...m.avisosEmOrdem(novas).map((a) => a.tipo)], ['sala', 'tarefas', 'desafio']);
  const lidos = m.avisosParaLer(novas);
  assert.deepEqual(JSON.parse(JSON.stringify(lidos)), { salas: ['s1'], tarefas: [1, 2], desafios: [9] });
  const restantes = m.semOsLidos(naoLidos, lidos);
  assert.deepEqual(JSON.parse(JSON.stringify(restantes)), { salas: [], tarefas: [5], desafios: [] });
  assert.equal(m.temNovidade(m.novidadesDe(dados, restantes)), false);
  // Notificação lida (no sino ou em outro aparelho): não volta na janela.
  assert.deepEqual([...m.novidadesDe(dados, { salas: [], tarefas: [2], desafios: [] }).tarefas.map((t) => t.id)], [2]);
  assert.equal(m.novidadesDe({ ...dados, sala: { ...sala, estou_na_sala: true } }, naoLidos).sala, null);
  assert.equal(m.novidadesDe({ ...dados, desafio: { id: 9, status: 'concluido' } }, naoLidos).desafio, null);
  assert.equal(m.estadoAoVivo(null), 'sem-sala');
  assert.equal(m.estadoAoVivo(sala), 'aberta');
  assert.equal(m.estadoAoVivo({ ...sala, estou_na_sala: true }), 'dentro');
  assert.equal(m.proximoIndice(3, 1, 4), 0);
  assert.equal(m.proximoIndice(0, -1, 4), 3);
});
