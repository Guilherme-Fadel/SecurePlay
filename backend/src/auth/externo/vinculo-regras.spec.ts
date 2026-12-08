import { contaDeTeste } from '../mfa/mfa-test-support';
import { Role } from '../roles.enum';
import type { IdentidadeExterna } from './id-token';
import { LojaEmMemoria } from './oidc-test-support';
import {
  RecusaLoginExterno,
  resolverConta,
  type MotivoRecusa,
} from './vinculo-regras';

function identidade(extra: Partial<IdentidadeExterna> = {}): IdentidadeExterna {
  return {
    sub: 'sub-prof',
    email: 'prof@escola.edu.br',
    hd: 'escola.edu.br',
    ...extra,
  };
}

function cenario() {
  const loja = new LojaEmMemoria();
  loja.dominios.set(1, ['escola.edu.br']);
  loja.contas.set(
    10,
    contaDeTeste({
      id: 10,
      email: 'prof@escola.edu.br',
      role: Role.TEACHER,
      empresa_id: 1,
    }),
  );
  return loja;
}

async function recusa(promessa: Promise<unknown>): Promise<MotivoRecusa> {
  try {
    await promessa;
  } catch (erro) {
    expect(erro).toBeInstanceOf(RecusaLoginExterno);
    return (erro as RecusaLoginExterno).motivo;
  }
  throw new Error('deveria recusar');
}

describe('resolverConta (vínculo da conta Google)', () => {
  it('primeiro login: e-mail igual ao da conta e domínio da escola criam o vínculo', async () => {
    const loja = cenario();
    const r = await resolverConta(loja, 'google', identidade(), true);
    expect(r.usuario.id).toBe(10);
    expect(r.vinculadoAgora).toBe(true);
    expect(loja.vinculos).toEqual([
      expect.objectContaining({
        usuario_id: 10,
        sub: 'sub-prof',
        email: 'prof@escola.edu.br',
      }),
    ]);
  });

  it('depois do vínculo, autentica pelo sub mesmo com outro e-mail no Google', async () => {
    const loja = cenario();
    await resolverConta(loja, 'google', identidade(), true);
    const r = await resolverConta(
      loja,
      'google',
      identidade({ email: 'novo.nome@escola.edu.br' }),
      true,
    );
    expect(r).toEqual({ usuario: loja.contas.get(10), vinculadoAgora: false });
    expect(loja.vinculos[0].usos).toBe(1);
  });

  it('recusa domínio fora da lista da escola', async () => {
    const loja = cenario();
    loja.dominios.set(1, ['outra.edu.br']);
    expect(
      await recusa(resolverConta(loja, 'google', identidade(), true)),
    ).toBe('dominio_nao_permitido');
    expect(loja.vinculos).toEqual([]);
  });

  it('lista de domínios vazia desliga o login da escola, inclusive para quem já vinculou', async () => {
    const loja = cenario();
    await resolverConta(loja, 'google', identidade(), true);
    loja.dominios.set(1, []);
    expect(
      await recusa(resolverConta(loja, 'google', identidade(), true)),
    ).toBe('dominio_nao_permitido');
  });

  it('recusa conta Google fora do Workspace (sem hd ou hd de outro domínio)', async () => {
    const loja = cenario();
    expect(
      await recusa(
        resolverConta(loja, 'google', identidade({ hd: null }), true),
      ),
    ).toBe('dominio_nao_gerenciado');
    expect(
      await recusa(
        resolverConta(loja, 'google', identidade({ hd: 'outra.edu.br' }), true),
      ),
    ).toBe('dominio_nao_gerenciado');
  });

  it('recusa aluno, mesmo com e-mail e domínio da escola', async () => {
    const loja = cenario();
    loja.contas.set(
      20,
      contaDeTeste({
        id: 20,
        email: 'aluno@escola.edu.br',
        role: Role.USER,
        empresa_id: 1,
      }),
    );
    expect(
      await recusa(
        resolverConta(
          loja,
          'google',
          identidade({ sub: 'sub-aluno', email: 'aluno@escola.edu.br' }),
          true,
        ),
      ),
    ).toBe('aluno');
    expect(loja.vinculos).toEqual([]);
  });

  it('recusa suporte e conta da plataforma (sem escola)', async () => {
    const loja = cenario();
    loja.contas.set(
      30,
      contaDeTeste({
        id: 30,
        email: 'suporte@escola.edu.br',
        role: Role.SUPPORT,
      }),
    );
    expect(
      await recusa(
        resolverConta(
          loja,
          'google',
          identidade({ sub: 's', email: 'suporte@escola.edu.br' }),
          true,
        ),
      ),
    ).toBe('papel_nao_permitido');
  });

  it('aceita coordenação e direção da escola', async () => {
    for (const role of [Role.COORDINATOR, Role.ADMIN]) {
      const loja = cenario();
      loja.contas.get(10)!.role = role;
      const r = await resolverConta(loja, 'google', identidade(), true);
      expect(r.vinculadoAgora).toBe(true);
    }
  });

  it('recusa conta inexistente sem criar nada (sem cadastro automático)', async () => {
    const loja = cenario();
    expect(
      await recusa(
        resolverConta(
          loja,
          'google',
          identidade({ sub: 'x', email: 'ninguem@escola.edu.br' }),
          true,
        ),
      ),
    ).toBe('conta_inexistente');
    expect(loja.contas.size).toBe(1);
    expect(loja.vinculos).toEqual([]);
  });

  it('recusa conta inativa', async () => {
    const loja = cenario();
    loja.contas.get(10)!.active = false;
    expect(
      await recusa(resolverConta(loja, 'google', identidade(), true)),
    ).toBe('conta_inativa');
  });

  it('vínculo apontando para conta apagada é recusado', async () => {
    const loja = cenario();
    await resolverConta(loja, 'google', identidade(), true);
    loja.contas.delete(10);
    expect(
      await recusa(resolverConta(loja, 'google', identidade(), true)),
    ).toBe('conta_inexistente');
  });

  it('conta que já tem outra conta Google vinculada não ganha um segundo vínculo', async () => {
    const loja = cenario();
    await resolverConta(loja, 'google', identidade(), true);
    expect(
      await recusa(
        resolverConta(loja, 'google', identidade({ sub: 'outro-sub' }), true),
      ),
    ).toBe('conta_ja_vinculada');
    expect(loja.vinculos).toHaveLength(1);
  });

  it('sub já vinculado a outra conta abre a conta do vínculo, nunca a do e-mail', async () => {
    const loja = cenario();
    loja.contas.set(
      11,
      contaDeTeste({
        id: 11,
        email: 'coord@escola.edu.br',
        role: Role.COORDINATOR,
        empresa_id: 1,
      }),
    );
    await resolverConta(loja, 'google', identidade(), true);
    const r = await resolverConta(
      loja,
      'google',
      identidade({ email: 'coord@escola.edu.br' }),
      true,
    );
    expect(r.usuario.id).toBe(10);
    expect(loja.vinculos).toHaveLength(1);
  });

  it('corrida: sub vinculado por outra requisição entre a leitura e a gravação', async () => {
    const loja = cenario();
    jest.spyOn(loja, 'criarVinculo').mockResolvedValueOnce(false);
    expect(
      await recusa(resolverConta(loja, 'google', identidade(), true)),
    ).toBe('sub_ja_vinculado');
  });

  it('o vínculo da conta de outra escola respeita a lista daquela escola', async () => {
    const loja = cenario();
    loja.contas.get(10)!.empresa_id = 2;
    loja.dominios.set(2, ['rede.edu.br']);
    expect(
      await recusa(resolverConta(loja, 'google', identidade(), true)),
    ).toBe('dominio_nao_permitido');
  });
});
