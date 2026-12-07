import { useParams, useSearchParams } from 'react-router-dom';
import { ApresentacaoAoVivo } from '@/components/aoVivo/ApresentacaoAoVivo';
import { voltaSegura } from '@/components/aoVivo/aoVivoModel';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Tela de apresentação do modo ao vivo, fora do menu do console, para o projetor. */
export default function AoVivoApresentacao() {
  const { salaId = '' } = useParams();
  const [params] = useSearchParams();
  const volta = voltaSegura(params.get('volta')) ?? '/admin/turmas';
  const id = UUID.test(salaId) ? salaId : null;
  return <ApresentacaoAoVivo key={id ?? 'invalida'} salaId={id} volta={volta} />;
}
