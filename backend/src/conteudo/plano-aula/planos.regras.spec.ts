import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role } from '../../auth/roles.enum';
import { planoVazio } from './plano-aula.contrato';
import {
  alvoDoPlano,
  assertAutor,
  atorDaEscola,
  materiaisNovos,
  pendenciasDoPlano,
  podeExcluir,
  podeLer,
  termoDeBusca,
  tituloDaCopia,
} from './planos.regras';

const professor = { id: 5, role: Role.TEACHER, empresa_id: 1 };
const colega = { id: 6, role: Role.TEACHER, empresa_id: 1 };
const coordenacao = { id: 7, role: Role.COORDINATOR, empresa_id: 1 };
const outraEscola = { id: 8, role: Role.ADMIN, empresa_id: 2 };
const plano = { autor_id: 5, empresa_id: 1 };

describe('P6: regras da biblioteca de planos', () => {
  it('quem escreveu lê; colega não; gestão lê os da própria escola', () => {
    expect(podeLer(professor, plano)).toBe(true);
    expect(podeLer(colega, plano)).toBe(false);
    expect(podeLer(coordenacao, plano)).toBe(true);
    expect(podeLer(outraEscola, plano)).toBe(false);
  });

  it('só quem escreveu altera: gestão = 403, fora do escopo = 404', () => {
    expect(() => assertAutor(professor, plano)).not.toThrow();
    expect(() => assertAutor(coordenacao, plano)).toThrow(ForbiddenException);
    expect(() => assertAutor(colega, plano)).toThrow(NotFoundException);
    expect(() => assertAutor(professor, null)).toThrow(NotFoundException);
  });

  it('gestão exclui só plano sem autor (conta apagada)', () => {
    expect(podeExcluir(coordenacao, plano)).toBe(false);
    expect(podeExcluir(coordenacao, { ...plano, autor_id: null })).toBe(true);
    expect(podeExcluir(colega, { ...plano, autor_id: null })).toBe(false);
  });

  it('conta sem escola não usa a biblioteca', () => {
    expect(() =>
      atorDaEscola({ id: 1, role: Role.PLATFORM_ADMIN, empresa_id: null }),
    ).toThrow(ForbiddenException);
  });

  it('alvo: módulo ou aula', () => {
    expect(
      alvoDoPlano({ tipo: 'modulo', modulo_id: 4, aula_id: null }),
    ).toEqual({ tipo: 'modulo', alvo_id: 4 });
    expect(alvoDoPlano({ tipo: 'aula', modulo_id: 4, aula_id: 12 })).toEqual({
      tipo: 'aula',
      alvo_id: 12,
    });
  });

  it('obrigatórios: nome, objetivo, atividade offline e um passo nomeado', () => {
    expect(pendenciasDoPlano(' ', planoVazio()).map((p) => p.caminho)).toEqual([
      'titulo',
      'objetivo',
      'atividade_offline',
      'roteiro',
    ]);
  });

  it('materiais novos, busca escapada e título da cópia', () => {
    const doc = {
      ...planoVazio(),
      materiais: [
        { id: 'a', nome: 'A', arquivo: 'planos/1/a.pdf' },
        { id: 'b', nome: 'B', arquivo: 'planos/1/b.pdf' },
      ],
    };
    expect(
      materiaisNovos(doc, { ...planoVazio(), materiais: [doc.materiais[0]] }),
    ).toEqual([{ indice: 1, chave: 'planos/1/b.pdf' }]);
    expect(termoDeBusca(' 50%_ ')).toBe('%50\\%\\_%');
    expect(termoDeBusca('  ')).toBeNull();
    expect(tituloDaCopia('x'.repeat(130))).toHaveLength(120);
  });
});
