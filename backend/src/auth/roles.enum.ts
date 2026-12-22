export enum Role {
  USER = 'user',
  ADMIN = 'admin',
  TEACHER = 'teacher',
  PLATFORM_ADMIN = 'platform_admin',
  /** Coordenação pedagógica da escola: vê todas as turmas e edita o pedagógico. */
  COORDINATOR = 'coordinator',
  /** Suporte da plataforma: só leitura no console da plataforma. */
  SUPPORT = 'support',
}
