import { useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { InfoCard } from '@/components/ui/visuals/InfoCard';
import { AdminCardHeading } from '@/components/admin/AdminListLayout';
import { ParameterToggle } from '@/components/admin/CompanyParametersTab';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { AcessibilidadeIcon } from '@/components/shared/AppRailIcons';
import { useAcessibilidade } from '@/contexts/AcessibilidadeContext';
import { TAMANHOS_TEXTO, normalizarPreferencias, type PreferenciasAcessibilidade } from '@/lib/acessibilidade';

/** Acessibilidade em Minha conta (console): as mesmas preferências do perfil do aluno. */
export function AcessibilidadeConta() {
  const { prefs, atualizar, vozDisponivel } = useAcessibilidade();
  const aparelhoReduz = useReducedMotion() === true;
  const [mensagem, setMensagem] = useState<{ texto: string; erro?: boolean } | null>(null);

  const mudar = (parcial: Partial<PreferenciasAcessibilidade>) => {
    setMensagem(null);
    void atualizar(parcial).then((salvo) => setMensagem(salvo
      ? { texto: 'Preferência salva na sua conta.' }
      : { texto: 'Não foi possível salvar na conta agora. Neste aparelho ela já vale.', erro: true }));
  };

  return (
    <>
      <InfoCard raised>
        <AdminCardHeading title="Acessibilidade" description="Tamanho do texto, contraste, animações, fonte e leitura em voz alta. Valem para você em qualquer aparelho." icon={<AcessibilidadeIcon size={19} />} />
        <InfoCard.Section className="settings-toggle-list">
          <div className="settings-toggle-row settings-select-row">
            <span className="settings-toggle-copy">
              <strong>Tamanho do texto</strong>
              <small>Aumenta textos e controles da área de conteúdo.</small>
            </span>
            <AppSelect aria-label="Tamanho do texto" value={String(prefs.texto)} onChange={(event) => mudar({ texto: normalizarPreferencias({ texto: Number(event.target.value) }).texto })}>
              {TAMANHOS_TEXTO.map(({ nivel, rotulo }) => <option key={nivel} value={nivel}>{rotulo}</option>)}
            </AppSelect>
          </div>
          <ParameterToggle title="Alto contraste" description="Textos de apoio, bordas e foco mais fortes, no tema claro e no escuro." checked={prefs.alto_contraste} disabled={false} onChange={(valor) => mudar({ alto_contraste: valor })} />
          <ParameterToggle
            title="Menos animações"
            description={aparelhoReduz ? 'Seu aparelho já pede menos animações, então ela fica ligada.' : 'Tira movimentos e transições das telas.'}
            checked={aparelhoReduz || prefs.menos_animacoes}
            disabled={aparelhoReduz}
            onChange={(valor) => mudar({ menos_animacoes: valor })}
          />
          <ParameterToggle title="Fonte para leitura fácil" description="Fonte do sistema com letras mais abertas e mais espaço entre as palavras." checked={prefs.fonte_leitura} disabled={false} onChange={(valor) => mudar({ fonte_leitura: valor })} />
          {vozDisponivel && <ParameterToggle title="Ler em voz alta" description="Mostra o botão Ouvir nas aulas, no quiz e nos jogos, com a voz do próprio navegador." checked={prefs.leitura_voz} disabled={false} onChange={(valor) => mudar({ leitura_voz: valor })} />}
        </InfoCard.Section>
      </InfoCard>
      {mensagem && <AdminFeedback variant={mensagem.erro ? 'error' : 'success'}>{mensagem.texto}</AdminFeedback>}
    </>
  );
}
