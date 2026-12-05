import {
  ALFABETO_CODIGO,
  FORMATO_CODIGO,
  gerarCodigo,
  iniciais,
  nomeNoCertificado,
  normalizarCodigo,
} from './certificado-codigo';

describe('código de verificação do certificado', () => {
  it('tem o formato SP-XXXXX-XXXXX com 32 símbolos sem 0, O, 1 e I', () => {
    expect(ALFABETO_CODIGO).toHaveLength(32);
    expect(new Set(ALFABETO_CODIGO).size).toBe(32);
    expect(ALFABETO_CODIGO).not.toMatch(/[01OI]/);
    for (let i = 0; i < 200; i++) {
      const codigo = gerarCodigo();
      expect(codigo).toMatch(FORMATO_CODIGO);
      expect(codigo).toHaveLength(14);
    }
  });

  it('usa os bytes do gerador sem viés (resto por 32)', () => {
    const fixo = () => Buffer.from([0, 31, 32, 255, 1, 2, 3, 4, 5, 6]);
    expect(gerarCodigo(fixo)).toBe('SP-2Z2Z3-45678');
  });

  it('códigos sorteados não se repetem em uma amostra grande', () => {
    const vistos = new Set(Array.from({ length: 5000 }, () => gerarCodigo()));
    expect(vistos.size).toBe(5000);
  });

  it('normaliza o que a pessoa digita e recusa o resto', () => {
    expect(normalizarCodigo('SP-ABCDE-23456')).toBe('SP-ABCDE-23456');
    expect(normalizarCodigo('sp abcde 23456')).toBe('SP-ABCDE-23456');
    expect(normalizarCodigo('abcde23456')).toBe('SP-ABCDE-23456');
    expect(normalizarCodigo('SP-ABCDE-2345O')).toBeNull();
    expect(normalizarCodigo('SP-ABCDE-2345')).toBeNull();
    expect(normalizarCodigo("SP-ABCDE-2345' OR 1=1")).toBeNull();
    expect(normalizarCodigo('x'.repeat(200))).toBeNull();
    expect(normalizarCodigo(undefined)).toBeNull();
  });
});

describe('iniciais na verificação pública', () => {
  it('uma letra por nome, sem partículas, em maiúsculas', () => {
    expect(iniciais('Ana Clara Souza')).toBe('A. C. S.');
    expect(iniciais('maria da silva e souza')).toBe('M. S. S.');
    expect(iniciais('  Érica   Ômega ')).toBe('É. Ô.');
    expect(iniciais('')).toBe('');
  });

  it('nunca devolve o nome inteiro', () => {
    const nome = 'Eduarda Viewer Prado';
    const resultado = iniciais(nome);
    for (const parte of nome.split(' ')) expect(resultado).not.toContain(parte);
  });
});

describe('nome impresso no certificado', () => {
  it('usa o nome real; sem nome, o apelido; nunca vazio', () => {
    expect(nomeNoCertificado({ name: ' Ana  Clara ', nickname: 'Raio' })).toBe(
      'Ana Clara',
    );
    expect(nomeNoCertificado({ name: '  ', nickname: 'Raio' })).toBe('Raio');
    expect(nomeNoCertificado({ name: '', nickname: null })).toBe('Estudante');
  });
});
