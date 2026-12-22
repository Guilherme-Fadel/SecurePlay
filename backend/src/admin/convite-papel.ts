import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Role } from '../auth/roles.enum';

export const PAPEIS_DE_CONVITE = [
  'user',
  'teacher',
  'coordinator',
  'admin',
  'support',
] as const;
export type PapelDeConvite = (typeof PAPEIS_DE_CONVITE)[number];

const PAPEIS: Record<PapelDeConvite, Role> = {
  user: Role.USER,
  teacher: Role.TEACHER,
  coordinator: Role.COORDINATOR,
  admin: Role.ADMIN,
  support: Role.SUPPORT,
};

/**
 * Papel do convite. O admin da escola convida aluno, professor ou coordenação;
 * só a plataforma convida administrador e suporte. `administrador` é o campo
 * legado e continua valendo.
 */
export function papelDoConvite(
  dto: { papel?: PapelDeConvite; administrador?: boolean },
  plataforma: boolean,
): Role {
  if (!plataforma) {
    if (dto.papel === 'admin')
      throw new ForbiddenException(
        'Somente a plataforma emite convite de administrador',
      );
    if (dto.papel === 'support')
      throw new ForbiddenException(
        'Somente a plataforma emite convite de suporte',
      );
    return dto.papel ? PAPEIS[dto.papel] : Role.USER;
  }
  if (dto.papel && dto.administrador && dto.papel !== 'admin')
    throw new BadRequestException(
      'O papel do convite não confere com o campo administrador',
    );
  if (dto.papel) return PAPEIS[dto.papel];
  return dto.administrador ? Role.ADMIN : Role.USER;
}
