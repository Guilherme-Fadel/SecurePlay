import { useEffect, useState } from 'react';
import { mensagemDeErro } from '@/components/admin/turmas/turmaUi';
import { previewAchievementRule, type AchievementRequirement } from '@/services/adminAchievements';
import { previewCountText } from './adminAchievementsModel';

interface RulePreviewCountProps {
  requirementType: AchievementRequirement;
  requirementValue: string;
  prerequisiteSlug: string;
  max: number;
}

type PreviewState = { key: string; text: string; muted?: boolean };

const WAIT_MS = 500;

/**
 * Quantos alunos atenderiam a regra hoje: só a contagem agregada, pedida meio segundo depois da última mudança.
 * O backend limita o tempo da consulta e guarda o resultado por um minuto.
 */
export function RulePreviewCount({ requirementType, requirementValue, prerequisiteSlug, max }: RulePreviewCountProps) {
  const amount = Number(requirementValue);
  const valid = /^\d+$/.test(requirementValue) && amount >= 1 && amount <= max;
  const key = valid ? `${requirementType}:${amount}:${prerequisiteSlug}` : '';
  const [state, setState] = useState<PreviewState | null>(null);

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      previewAchievementRule({ requirementType, requirementValue: amount, prerequisiteSlug: prerequisiteSlug || null }, controller.signal).then(
        (result) => setState({
          key,
          text: result.available ? previewCountText(result.count, result.capped) : 'A contagem demorou demais agora. Tente de novo em instantes.',
          muted: !result.available,
        }),
        (error: unknown) => { if (!controller.signal.aborted) setState({ key, text: mensagemDeErro(error, 'Não foi possível contar agora.'), muted: true }); },
      );
    }, WAIT_MS);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [key, requirementType, amount, prerequisiteSlug]);

  const text = !valid ? 'Informe uma quantidade válida para ver quantos alunos atenderiam a regra.' : state?.key === key ? state.text : 'Contando alunos…';
  return <p className={`achievement-rule-count${!valid || state?.key !== key || state.muted ? ' is-muted' : ''}`} role="status" aria-live="polite">{text}</p>;
}
