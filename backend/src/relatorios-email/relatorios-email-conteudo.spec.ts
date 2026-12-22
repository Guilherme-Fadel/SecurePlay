import { renderEmailHtml } from '../registration/email-layout';
import type { RelatorioInstituicao } from '../admin/relatorios/instituicao/relatorio-instituicao.regras';
import type { ResumoSemanalTurma } from './relatorios-email-dados';
import {
  emailMensalEscola,
  emailSemanalProfessor,
} from './relatorios-email-conteudo';

const marca = {
  home: 'https://secureplaybr.com/',
  logo: 'https://secureplaybr.com/l.png',
  logoDark: 'https://secureplaybr.com/d.png',
  symbol: 'https://secureplaybr.com/s.png',
};

function turma(extra: Partial<ResumoSemanalTurma> = {}) {
  return {
    id: 40,
    nome: '5º A',
    cadastrados: 25,
    ativos: 18,
    aulas: 42,
    partidas: 60,
    certificados: 2,
    tarefasVencidas: { tarefas: 2, noPrazo: 30, atrasadas: 5, pendentes: 15 },
    tarefasDaSemana: 1,
    desafio: { jogo: 'Caça-Golpes', batido: true },
    semAtividade: ['Ana', 'Bia'],
    semAtividadeTotal: 2,
    link: 'https://secureplaybr.com/admin/turmas/40/painel',
    ...extra,
  };
}

const LINK_SAIR = 'https://secureplaybr.com/relatorios/descadastrar#tok';

describe('e-mail semanal do professor', () => {
  it('traz os números por turma, link da turma e descadastro', () => {
    const email = emailSemanalProfessor({
      primeiroNome: 'Carla',
      semana: '2026-11-30',
      turmas: [turma()],
      linkTurmas: 'https://secureplaybr.com/admin/turmas',
      linkDescadastro: LINK_SAIR,
    });
    expect(email.subject).toBe(
      'Semana da turma 5º A na SecurePlay (30/11 a 06/12)',
    );
    expect(email.text).toContain('Alunos ativos na semana: 18 de 25');
    expect(email.text).toContain('Entregas no prazo: 30');
    expect(email.text).toContain('Tarefas que vencem nesta semana: 1');
    expect(email.text).toContain('Desafio da semana: Batido (Caça-Golpes)');
    expect(email.text).toContain('Certificados novos: 2');
    expect(email.text).toContain(
      'Abrir a turma: https://secureplaybr.com/admin/turmas/40/painel',
    );
    expect(email.text).toContain(LINK_SAIR);
    expect(email.content.unsubscribe?.url).toBe(LINK_SAIR);
    expect(email.content.action.url).toBe(
      'https://secureplaybr.com/admin/turmas/40/painel',
    );
    const html = renderEmailHtml(email.subject, email.content, marca);
    expect(html).toContain('Turma 5º A');
    expect(html).toContain(
      'href="https://secureplaybr.com/admin/turmas/40/painel"',
    );
  });

  it('aviso de inatividade só com primeiro nome, no máximo 5 e tom positivo', () => {
    const email = emailSemanalProfessor({
      primeiroNome: 'Carla',
      semana: '2026-11-30',
      turmas: [
        turma({
          semAtividade: ['Ana', 'Bia', 'Caio', 'Duda', 'Eva'],
          semAtividadeTotal: 8,
        }),
        turma({ id: 41, nome: '5º B', semAtividade: [], semAtividadeTotal: 0 }),
      ],
      linkTurmas: 'https://secureplaybr.com/admin/turmas',
      linkDescadastro: LINK_SAIR,
    });
    expect(email.text).toContain(
      'Sem atividade há 14 dias ou mais: Ana, Bia, Caio, Duda, Eva e 3 outros alunos.',
    );
    expect(email.text).toContain('ajudar a retomar o ritmo');
    expect(email.text).not.toMatch(/punid|advert|reprova/i);
    expect(email.content.action.url).toBe(
      'https://secureplaybr.com/admin/turmas',
    );
    expect(email.subject).toContain('das suas turmas');
  });

  it('escapa dados dinâmicos no HTML (nome de turma e de aluno)', () => {
    const email = emailSemanalProfessor({
      primeiroNome: '<b>Carla</b>',
      semana: '2026-11-30',
      turmas: [
        turma({
          nome: '<script>alert(1)</script>',
          semAtividade: ['<img src=x onerror=1>'],
          semAtividadeTotal: 1,
        }),
      ],
      linkTurmas: 'https://secureplaybr.com/admin/turmas',
      linkDescadastro: LINK_SAIR,
    });
    const html = renderEmailHtml(email.subject, email.content, marca);
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<b>Carla</b>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('nunca leva nome completo ou e-mail de aluno (só o que a leitura entrega)', () => {
    const email = emailSemanalProfessor({
      primeiroNome: 'Carla',
      semana: '2026-11-30',
      turmas: [turma({ semAtividade: ['Ana'], semAtividadeTotal: 1 })],
      linkTurmas: 'https://secureplaybr.com/admin/turmas',
      linkDescadastro: LINK_SAIR,
    });
    const tudo =
      email.text +
      renderEmailHtml(email.subject, email.content, marca) +
      email.subject;
    expect(tudo).not.toMatch(/Ana Souza|@aluno|aluno\d+@/);
  });

  it('mais de 10 turmas: detalha 10 e manda o resto para o console', () => {
    const turmas = Array.from({ length: 12 }, (_, i) =>
      turma({ id: i + 1, nome: `T${i + 1}` }),
    );
    const email = emailSemanalProfessor({
      primeiroNome: 'Carla',
      semana: '2026-11-30',
      turmas,
      linkTurmas: 'https://secureplaybr.com/admin/turmas',
      linkDescadastro: LINK_SAIR,
    });
    expect(email.content.sections).toHaveLength(10);
    expect(email.text).toContain('2 outras turmas estão no console.');
  });
});

function relatorio(): RelatorioInstituicao {
  const indicadores = {
    alunosCadastrados: 100,
    alunosAtivos: 64,
    engajamento: 64,
    aulas: 300,
    modulos: 12,
    certificados: 9,
    partidas: 500,
    xp: 9000,
    xpMedio: 140,
    acertoQuiz: 81,
    quizzes: 40,
    tarefas: { noPrazo: 80, atrasadas: 10, pendentes: 30 },
    desafios: { batidos: 3, naoBatidos: 1 },
  };
  return {
    empresa: { id: 3, nome: 'Escola <Modelo>' },
    meses: 1,
    inicio: '2026-11-01',
    fim: '2026-11-30',
    resumo: indicadores,
    porMes: [{ mes: '2026-11', ...indicadores }],
    turmas: [
      {
        id: 40,
        nome: '5º A',
        anoLetivo: 2026,
        ...indicadores,
        alunosAtivos: 20,
        alunosCadastrados: 25,
      },
    ],
    alunosSemTurma: 4,
    geradoEm: '2026-11-30T23:59:59.999Z',
  };
}

describe('e-mail mensal da direção', () => {
  it('indicadores gerais, tabela por turma e link do relatório, sem aluno nenhum', () => {
    const email = emailMensalEscola({
      primeiroNome: 'Rita',
      mes: '2026-11',
      relatorio: relatorio(),
      linkRelatorio: 'https://secureplaybr.com/admin/relatorios/escola',
      linkDescadastro: LINK_SAIR,
    });
    expect(email.subject).toBe('Relatório de novembro de 2026 na SecurePlay');
    expect(email.text).toContain('Alunos ativos: 64 de 100 (64%)');
    expect(email.text).toContain('Acerto médio nos quizzes: 81%');
    expect(email.text).toContain('Desafios da semana batidos: 3 de 4');
    expect(email.text).toContain(
      '5º A: 20/25 ativos · 300 aulas · 500 partidas',
    );
    expect(email.text).toContain('4 alunos ainda estão sem turma.');
    expect(email.content.action).toEqual({
      label: 'Abrir relatório da escola',
      url: 'https://secureplaybr.com/admin/relatorios/escola',
    });
    expect(email.content.unsubscribe?.url).toBe(LINK_SAIR);
    const html = renderEmailHtml(email.subject, email.content, marca);
    expect(html).toContain('Escola &lt;Modelo&gt;');
    expect(html).not.toContain('<Modelo>');
    expect(html).toContain('Por turma');
  });
});
