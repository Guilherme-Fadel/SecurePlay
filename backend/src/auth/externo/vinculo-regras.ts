import type { Usuario } from '../../usuario/usuario.entity';
import { Role } from '../roles.enum';
import type { IdentidadeExterna } from './id-token';
import type { ProvedorExterno } from './provedores';

/**
 * Login pela escola só para a equipe. Alunos continuam com login/código e senha
 * (muitas crianças não têm conta Google; minimização de dados). Plataforma e
 * suporte não têm escola, logo não têm domínio cadastrado.
 */
export const PAPEIS_LOGIN_EXTERNO: readonly Role[] = [
  Role.TEACHER,
  Role.COORDINATOR,
  Role.ADMIN,
];

/** Motivo interno da recusa: vai para o log; a pessoa vê só a mensagem genérica. */
export type MotivoRecusa =
  | 'dominio_nao_gerenciado'
  | 'dominio_nao_permitido'
  | 'conta_inexistente'
  | 'aluno'
  | 'papel_nao_permitido'
  | 'conta_inativa'
  | 'email_diferente'
  | 'conta_ja_vinculada'
  | 'sub_ja_vinculado'
  | 'tentativa_invalida'
  | 'id_token_invalido';

export class RecusaLoginExterno extends Error {
  constructor(readonly motivo: MotivoRecusa) {
    super(`Login externo recusado: ${motivo}`);
    this.name = 'RecusaLoginExterno';
  }
}

export interface VinculoExistente {
  id: number;
  usuario_id: number;
  sub: string;
}

/** Acesso a dados usado pelas regras (o banco em produção, memória nos testes). */
export interface LojaVinculos {
  vinculoPorSub(
    provedor: ProvedorExterno,
    sub: string,
  ): Promise<VinculoExistente | null>;
  vinculoDoUsuario(
    usuarioId: number,
    provedor: ProvedorExterno,
  ): Promise<VinculoExistente | null>;
  usuarioPorId(id: number): Promise<Usuario | null>;
  usuarioPorEmail(email: string): Promise<Usuario | null>;
  dominiosDaEmpresa(empresaId: number): Promise<string[]>;
  /** false quando o `sub` (ou a conta) já tem vínculo (índice único). */
  criarVinculo(dados: {
    usuarioId: number;
    provedor: ProvedorExterno;
    sub: string;
    email: string;
  }): Promise<boolean>;
  registrarUso(vinculoId: number): Promise<void>;
}

export interface ContaResolvida {
  usuario: Usuario;
  /** true no primeiro login (vínculo criado agora). */
  vinculadoAgora: boolean;
}

export function dominioDoEmail(email: string): string {
  return email.slice(email.lastIndexOf('@') + 1).toLowerCase();
}

function contaElegivel(usuario: Usuario): MotivoRecusa | null {
  if (usuario.role === Role.USER) return 'aluno';
  if (!PAPEIS_LOGIN_EXTERNO.includes(usuario.role))
    return 'papel_nao_permitido';
  if (!usuario.active || !usuario.empresa_id) return 'conta_inativa';
  return null;
}

/**
 * Decide qual conta a identidade externa abre.
 *
 * 1. O domínio do e-mail tem de ser o domínio gerenciado do Workspace (`hd`).
 * 2. Se o `sub` já tem vínculo, a conta é a do vínculo (não importa o e-mail).
 * 3. Senão (primeiro login): precisa existir conta com o mesmo e-mail, de equipe,
 *    ativa, sem outro vínculo com o provedor; aí o vínculo é criado.
 * Nos dois casos o domínio precisa estar na lista da escola da conta (lista vazia
 * = login com Google desligado para a escola).
 */
export async function resolverConta(
  loja: LojaVinculos,
  provedor: ProvedorExterno,
  identidade: IdentidadeExterna,
  exigeDominioGerenciado: boolean,
): Promise<ContaResolvida> {
  const dominio = dominioDoEmail(identidade.email);
  if (exigeDominioGerenciado && identidade.hd !== dominio)
    throw new RecusaLoginExterno('dominio_nao_gerenciado');

  const permitido = async (usuario: Usuario) => {
    const motivo = contaElegivel(usuario);
    if (motivo) throw new RecusaLoginExterno(motivo);
    const dominios = await loja.dominiosDaEmpresa(usuario.empresa_id);
    if (!dominios.includes(dominio))
      throw new RecusaLoginExterno('dominio_nao_permitido');
  };

  const vinculo = await loja.vinculoPorSub(provedor, identidade.sub);
  if (vinculo) {
    const usuario = await loja.usuarioPorId(vinculo.usuario_id);
    if (!usuario) throw new RecusaLoginExterno('conta_inexistente');
    await permitido(usuario);
    await loja.registrarUso(vinculo.id);
    return { usuario, vinculadoAgora: false };
  }

  const usuario = await loja.usuarioPorEmail(identidade.email);
  if (!usuario) throw new RecusaLoginExterno('conta_inexistente');
  if ((usuario.email ?? '').trim().toLowerCase() !== identidade.email)
    throw new RecusaLoginExterno('email_diferente');
  await permitido(usuario);
  if (await loja.vinculoDoUsuario(usuario.id, provedor))
    throw new RecusaLoginExterno('conta_ja_vinculada');
  const criado = await loja.criarVinculo({
    usuarioId: usuario.id,
    provedor,
    sub: identidade.sub,
    email: identidade.email,
  });
  if (!criado) throw new RecusaLoginExterno('sub_ja_vinculado');
  return { usuario, vinculadoAgora: true };
}
