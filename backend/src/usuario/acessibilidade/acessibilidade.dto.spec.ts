import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PreferenciaAcessibilidadeDto } from './acessibilidade.dto';
import { paraResposta } from './acessibilidade.service';

const valido = {
  texto: 2,
  alto_contraste: true,
  menos_animacoes: false,
  fonte_leitura: true,
  leitura_voz: true,
};

async function erros(corpo: Record<string, unknown>) {
  const dto = plainToInstance(PreferenciaAcessibilidadeDto, corpo);
  return (await validate(dto, { whitelist: true })).map((e) => e.property);
}

describe('PreferenciaAcessibilidadeDto', () => {
  it('aceita o conjunto completo e os três tamanhos de texto', async () => {
    expect(await erros(valido)).toEqual([]);
    for (const texto of [0, 1, 2])
      expect(await erros({ ...valido, texto })).toEqual([]);
  });

  it('recusa tamanho fora de 0 a 2, fracionado ou em texto', async () => {
    for (const texto of [-1, 3, 1.5, '1', null])
      expect(await erros({ ...valido, texto })).toEqual(['texto']);
  });

  it('exige booleanos de verdade em cada opção', async () => {
    expect(await erros({ ...valido, alto_contraste: 'sim' })).toEqual([
      'alto_contraste',
    ]);
    expect(await erros({ ...valido, leitura_voz: 1 })).toEqual(['leitura_voz']);
    const faltando: Record<string, unknown> = { ...valido };
    delete faltando.fonte_leitura;
    delete faltando.menos_animacoes;
    expect((await erros(faltando)).sort()).toEqual([
      'fonte_leitura',
      'menos_animacoes',
    ]);
  });
});

describe('paraResposta', () => {
  it('sem linha devolve o padrão e normaliza tinyint do banco', () => {
    expect(paraResposta(null)).toEqual({
      texto: 0,
      alto_contraste: false,
      menos_animacoes: false,
      fonte_leitura: false,
      leitura_voz: false,
    });
    expect(
      paraResposta({
        texto: '2' as never,
        alto_contraste: 1 as never,
        menos_animacoes: 0 as never,
        fonte_leitura: 1 as never,
        leitura_voz: 0 as never,
      }),
    ).toEqual({
      texto: 2,
      alto_contraste: true,
      menos_animacoes: false,
      fonte_leitura: true,
      leitura_voz: false,
    });
    expect(paraResposta({ texto: 9 }).texto).toBe(0);
  });
});
