export type LegalDocument = 'privacy' | 'terms';

export const legalDocuments = {
  privacy: { title: 'Cuidamos dos seus dados', eyebrow: 'PRIVACIDADE' },
  terms: { title: 'Combinados para uma aventura segura', eyebrow: 'TERMOS DE USO' },
};

/* Texto jurídico aprovado: cada seção agrupa seu título e parágrafo; altere só a marcação. */
export function LegalDocumentContent({ document }: { document: LegalDocument }) {
  if (document === 'privacy') return <>
    <p className="legal-intro">A SecurePlay foi criada para ensinar segurança digital de um jeito divertido. Usamos apenas os dados necessários para criar seu acesso, guardar seu progresso e manter a plataforma segura.</p>
    <section>
      <h2>O que guardamos</h2>
      <p>Nome, apelido de aventura, usuário ou e-mail, telefone (quando informado), data de nascimento, escola ou organização, progresso nas missões, jogos e conquistas, e registros de acesso, como o último uso da conta. Esses dados fazem a plataforma funcionar, adequam o conteúdo à faixa etária e permitem que educadores e responsáveis acompanhem o aprendizado.</p>
    </section>
    <section>
      <h2>Como protegemos você</h2>
      <p>Não mostramos seu nome completo no ranking para outras pessoas. No lugar dele, usamos um apelido de aventura. Não vendemos dados pessoais, não fazemos propaganda e não usamos seus dados para perfis de consumo.</p>
    </section>
    <section>
      <h2>Quem cuida dos dados</h2>
      <p>A escola ou organização que enviou o convite decide como a plataforma é usada com seus alunos e é a controladora dos dados. A SecurePlay trata esses dados em nome dela, como operadora, seguindo a Lei Geral de Proteção de Dados (LGPD).</p>
    </section>
    <section>
      <h2>Com quem compartilhamos</h2>
      <p>Somente com a escola ou organização e com os serviços técnicos de que a plataforma precisa para funcionar: hospedagem, envio de e-mails, armazenamento de imagens e vídeos das aulas e verificação contra robôs no cadastro. Esses serviços só tratam os dados para prestar esse serviço.</p>
    </section>
    <section>
      <h2>Por quanto tempo guardamos</h2>
      <p>Enquanto a conta estiver em uso. Contas de alunos sem acesso por muito tempo, ou cuja exclusão for pedida, são anonimizadas: nome, contato e data de nascimento são apagados e o progresso permanece sem identificar ninguém.</p>
    </section>
    <section>
      <h2>Ajuda de um adulto</h2>
      <p>Se você tem menos de 13 anos, a conta só deve ser criada com autorização de um responsável. A escola registra esse consentimento e o responsável pode pedir para ver, corrigir ou apagar os dados da criança a qualquer momento.</p>
    </section>
    <section>
      <h2>Seus direitos</h2>
      <p>Você, ou o responsável, pode pedir uma cópia dos dados, a correção de informações, a anonimização da conta e saber com quem os dados foram compartilhados. Faça o pedido à escola ou organização; ela aciona a SecurePlay e o pedido é atendido em até 15 dias.</p>
    </section>
    <section>
      <h2>Fale com a gente</h2>
      <p>Para perguntas sobre privacidade, fale com a escola ou organização que enviou seu convite. Se algo parecer errado com seus dados, avise um adulto de confiança.</p>
    </section>
  </>;
  return <>
    <p className="legal-intro">A SecurePlay é um espaço de aprendizagem. Ao usar a plataforma, você concorda em cuidar da sua conta e respeitar as outras pessoas.</p>
    <section>
      <h2>Use com segurança</h2>
      <p>Não compartilhe sua senha, não tente acessar a conta de outra pessoa e conte a um adulto de confiança se algo parecer estranho.</p>
    </section>
    <section>
      <h2>Missões e recompensas</h2>
      <p>Seu progresso, XP e conquistas são pessoais. Eles existem para apoiar o aprendizado e podem ser ajustados pela organização responsável pela turma.</p>
    </section>
    <section>
      <h2>Responsáveis e educadores</h2>
      <p>Quem administra a turma é responsável por convidar participantes, orientar o uso da plataforma e apoiar crianças que precisem de ajuda.</p>
    </section>
    <section>
      <h2>Precisa de ajuda?</h2>
      <p>Converse com um responsável, educador ou administrador da sua organização antes de continuar se tiver dúvidas sobre estas regras.</p>
    </section>
  </>;
}
