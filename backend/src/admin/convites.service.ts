import {
  BadRequestException,
  ForbiddenException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { DataSource, Repository } from 'typeorm';
import {
  aplicarOrdenacaoDaGrid,
  type PedidoDeOrdenacao,
  ULTIMO_ACESSO_SQL,
} from '../common/utils/ordenacao-grid';
import { Empresa } from '../empresa/empresa.entity';
import { Role } from '../auth/roles.enum';
import { Usuario } from '../usuario/usuario.entity';
import {
  normalizePhone,
  normalizeUsername,
  usernameTaken,
} from '../usuario/login-identity';
import { UsuarioAula } from '../conteudo/usuario-aula/usuario-aula.entity';
import { CompleteCadastroConviteDto } from './dto/complete-cadastro-convite.dto';
import { CreateConviteDto } from './dto/create-convite.dto';
import { Convite } from './entities/convite.entity';
import { RegistrationService } from '../registration/registration.service';
import { AdminAuditService } from './admin-audit.service';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { removerVinculosAoMudarPapel } from '../turma/turma-vinculos';
import { Turma } from '../turma/entities/turma.entity';
import { TurmaAluno } from '../turma/entities/turma-aluno.entity';
import { ConviteTurma } from '../turma/entities/convite-turma.entity';
import { papelDoConvite } from './convite-papel';
import {
  filtrarPorTurma,
  turmasDosUsuarios,
  type PapelFiltro,
} from '../turma/turma-usuarios';
import { ensurePendingRankingSeasonsClosed } from '../dashboard/ranking-history';
import { AdminAuditEvent } from './entities/admin-audit-event.entity';
import { UpdateAdminUserDto } from './dto/update-admin-user.dto';
import { UsuarioLoginExterno } from '../auth/externo/usuario-login-externo.entity';
import { getLocalDateKey } from '../common/utils/date.utils';
import { CLAUSULA_ESCAPE_LIKE, padraoLike } from '../common/utils/like';
import { ACCOUNT_CHANGED_EVENT } from '../auth/session';
import { NOTIFICATION_EVENTS } from '../notification/notification-events';
import { erroParaLog } from '../common/utils/erro-log';
import { ehDaPlataforma, ehGestao } from '../auth/permissoes';

type ConviteFiltros = {
  page?: number;
  pageSize?: number;
  search?: string;
  sort?: 'asc' | 'desc';
} & PedidoDeOrdenacao;

type UsuarioFiltros = PedidoDeOrdenacao & {
  page?: number;
  pageSize?: number;
  search?: string;
  papel?: PapelFiltro;
  /** Id da turma ou 'nenhuma' para quem ainda não tem turma. */
  turma?: number | 'nenhuma';
  status?: 'active' | 'inactive' | 'management';
  sort?: 'asc' | 'desc';
};

@Injectable()
export class ConvitesService {
  private readonly logger = new Logger(ConvitesService.name);

  constructor(
    @Inject('CONVITE_REPOSITORY')
    private readonly conviteRepository: Repository<Convite>,
    @Inject('USUARIO_REPOSITORY')
    private readonly usuarioRepository: Repository<Usuario>,
    @Inject('EMPRESA_REPOSITORY')
    private readonly empresaRepository: Repository<Empresa>,
    private readonly registrationService: RegistrationService,
    private readonly adminAuditService: AdminAuditService,
    private readonly eventEmitter: EventEmitter2,
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
  ) {}

  async listarUsuarios(userId: number) {
    const empresa = await this.getEmpresaDoAdministrador(userId);
    return this.listarUsuariosDaEmpresa(empresa.id);
  }

  async obterUsuario(userId: number, usuarioId: number) {
    const empresa = await this.getEmpresaDoAdministrador(userId);
    return this.obterUsuarioDaEmpresa(empresa.id, usuarioId);
  }

  async obterUsuarioDaEmpresa(empresaId: number, usuarioId: number) {
    const usuario = await this.getUsuarioDaEmpresa(empresaId, usuarioId);
    return {
      ...this.toUsuarioResumo(usuario),
      empresa: await this.empresaVinculada(usuario.empresa_id),
    };
  }

  async obterPropriosDadosPlataforma(atorId: number, usuarioId: number) {
    const actor = await this.usuarioRepository.findOne({
      where: { id: atorId },
    });
    if (actor?.role !== Role.PLATFORM_ADMIN || atorId !== usuarioId)
      throw new ForbiddenException('Acesso indisponível');
    return {
      ...this.toUsuarioResumo(actor),
      empresa: await this.empresaVinculada(actor.empresa_id),
    };
  }

  async atualizarUsuario(
    atorId: number,
    usuarioId: number,
    dto: UpdateAdminUserDto,
    empresaId?: number,
  ) {
    const actor = await this.usuarioRepository.findOne({
      where: { id: atorId },
    });
    if (
      !actor ||
      !actor.active ||
      ![Role.ADMIN, Role.PLATFORM_ADMIN].includes(actor.role)
    )
      throw new ForbiddenException('Acesso indisponível');
    const platform = actor.role === Role.PLATFORM_ADMIN;
    const scope = platform ? empresaId : actor.empresa_id;
    if (
      !platform &&
      (!scope || (empresaId !== undefined && empresaId !== scope))
    )
      throw new ForbiddenException('Empresa inválida');
    if (!platform && atorId === usuarioId)
      throw new ForbiddenException(
        'Somente o administrador da plataforma pode editar os próprios dados',
      );
    let empresaDoApelido: number | null = null;
    try {
      const result = await this.dataSource.transaction(async (manager) => {
        if (
          scope &&
          !(await manager.findOne(Empresa, {
            where: { id: scope },
            lock: { mode: 'pessimistic_write' },
          }))
        )
          throw new NotFoundException('Empresa não encontrada');
        const target = await manager.findOne(Usuario, {
          where: scope
            ? { id: usuarioId, empresa_id: scope }
            : { id: usuarioId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!target)
          throw new NotFoundException('Usuário não encontrado nesta empresa');
        if (
          target.role === Role.PLATFORM_ADMIN &&
          (!platform || target.id !== atorId)
        )
          throw new ForbiddenException(
            'Esta conta só pode ser editada pelo próprio administrador da plataforma',
          );
        if (target.role === Role.SUPPORT && !platform)
          throw new ForbiddenException(
            'Esta conta só pode ser editada pela plataforma',
          );
        if (dto.role && ehDaPlataforma(target.role))
          throw new BadRequestException(
            'O perfil da plataforma não pode ser alterado',
          );
        const email =
          dto.email === undefined
            ? target.email
            : (dto.email?.trim().toLowerCase() ?? null);
        const nextRole = dto.role ?? target.role;
        if (nextRole !== Role.USER && !email)
          throw new BadRequestException(
            'Contas administrativas precisam de e-mail',
          );
        if (dto.role && dto.role !== Role.USER && target.login_code)
          throw new BadRequestException(
            'Use um convite de administrador para contas com código escolar',
          );
        // Professor e coordenação são contas de adulto: aluno criado sem e-mail não muda de papel numa edição.
        if (
          (dto.role === Role.TEACHER || dto.role === Role.COORDINATOR) &&
          target.role !== dto.role &&
          !target.email
        )
          throw new BadRequestException(
            dto.role === Role.TEACHER
              ? 'Use um convite de professor para contas sem e-mail'
              : 'Use um convite de coordenação para contas sem e-mail',
          );
        if (email !== target.email && target.password_change_required)
          throw new BadRequestException(
            'Conclua a definição de senha antes de alterar o e-mail',
          );
        if (
          dto.role !== undefined &&
          dto.role !== Role.ADMIN &&
          target.role === Role.ADMIN &&
          target.active &&
          (await manager.count(Usuario, {
            where: {
              empresa_id: target.empresa_id,
              role: Role.ADMIN,
              active: true,
            },
          })) <= 1
        )
          throw new BadRequestException(
            'A empresa precisa manter ao menos um administrador ativo',
          );
        const fields: string[] = [];
        if (dto.name !== undefined) {
          const name = dto.name.trim();
          if (name.length < 2)
            throw new BadRequestException('Informe um nome válido');
          target.name = name;
          fields.push('name');
        }
        if (dto.email !== undefined && email !== target.email) {
          if (!email && !target.login_code)
            throw new BadRequestException('Este acesso exige um e-mail');
          target.email = email;
          target.email_verified_at = null;
          target.email_verification_token_hash = null;
          target.email_verification_expires_at = null;
          target.password_reset_token_hash = null;
          target.password_reset_expires_at = null;
          target.password_setup_token_hash = null;
          target.password_setup_expires_at = null;
          // Login pela escola (A8): o vínculo com o Google foi feito para o e-mail
          // anterior; com outro e-mail, a conta Google antiga não abre mais esta conta.
          await manager.delete(UsuarioLoginExterno, { usuario_id: target.id });
          fields.push('email');
        }
        if (dto.username !== undefined) {
          const username = normalizeUsername(dto.username);
          if (username !== target.username) {
            if (
              username &&
              (await manager.findOne(Usuario, {
                where: { username },
                select: { id: true },
              }))
            )
              throw usernameTaken();
            if (!username && !target.email && !target.login_code)
              throw new BadRequestException(
                'Este acesso exige um usuário, e-mail ou código escolar',
              );
            target.username = username;
            fields.push('username');
          }
        }
        if (dto.nickname !== undefined) {
          target.nickname = dto.nickname?.trim() || null;
          target.nickname_pending = null;
          target.nickname_request_status = 'none';
          empresaDoApelido = target.empresa_id;
          fields.push('nickname');
        }
        if (dto.level !== undefined) {
          target.level = dto.level;
          fields.push('level');
        }
        if (dto.role && (dto.role as Role) !== target.role) {
          await removerVinculosAoMudarPapel(
            manager,
            target.id,
            target.role,
            dto.role as Role,
          );
          target.role = dto.role as Role;
          fields.push('role');
        }
        // Aluno não tem telefone: recusa o envio e apaga o que tenha ficado gravado.
        const phone =
          dto.phone !== undefined
            ? normalizePhone(dto.phone)
            : (target.phone ?? null);
        if (target.role === Role.USER && dto.phone && phone)
          throw new BadRequestException('Aluno não tem telefone cadastrado');
        const finalPhone = target.role === Role.USER ? null : phone;
        if (finalPhone !== (target.phone ?? null)) {
          target.phone = finalPhone;
          fields.push('phone');
        }
        if (!fields.length) return this.toUsuarioResumo(target);
        if (
          fields.includes('email') ||
          fields.includes('role') ||
          fields.includes('username')
        )
          target.session_version = (target.session_version ?? 0) + 1;
        await manager.save(Usuario, target);
        if (target.empresa_id)
          await manager.save(AdminAuditEvent, {
            empresa_id: target.empresa_id,
            ator_id: atorId,
            acao: 'usuario.atualizado',
            alvo_tipo: 'usuario',
            alvo_id: target.id,
            detalhes: { campos: fields },
          });
        return this.toUsuarioResumo(target);
      });
      // Papel ou e-mail mudou: o cache curto de conta deste processo não pode segurar o antigo.
      this.eventEmitter.emit(ACCOUNT_CHANGED_EVENT, { userId: usuarioId });
      // Apelido definido pela gestão encerra o pedido pendente: atualiza o resumo dos admins.
      if (empresaDoApelido)
        this.eventEmitter.emit(NOTIFICATION_EVENTS.apelidoSolicitado, {
          empresaId: empresaDoApelido,
        });
      return result;
    } catch (error) {
      if ((error as { code?: string }).code === 'ER_DUP_ENTRY') {
        const message = (error as { sqlMessage?: string }).sqlMessage ?? '';
        if (message.includes('ux_usuario_username')) throw usernameTaken();
        throw new ConflictException('O e-mail já está em uso');
      }
      throw error;
    }
  }

  async listarUsuariosDaEmpresa(empresaId: number) {
    const usuarios = await this.usuarioRepository.find({
      where: { empresa_id: empresaId },
      order: { name: 'ASC' },
    });

    return usuarios.map((usuario) => this.toUsuarioResumo(usuario));
  }

  async listarUsuariosPaginados(userId: number, filtros: UsuarioFiltros) {
    const empresa = await this.getEmpresaDoAdministrador(userId);
    return this.listarUsuariosPaginadosDaEmpresa(empresa.id, filtros);
  }

  async listarUsuariosPaginadosDaEmpresa(
    empresaId: number,
    filtros: UsuarioFiltros,
  ) {
    const { page, pageSize, search } = this.normalizarFiltrosPaginados(filtros);
    const query = this.usuarioRepository
      .createQueryBuilder('usuario')
      .where('usuario.empresa_id = :empresaId', { empresaId });

    if (filtros.status === 'active') {
      query.andWhere('usuario.active = :active', { active: true });
    } else if (filtros.status === 'inactive') {
      query.andWhere('usuario.active = :active', { active: false });
    } else if (filtros.status === 'management') {
      query.andWhere('usuario.role IN (:...roles)', {
        roles: [
          Role.ADMIN,
          Role.COORDINATOR,
          Role.PLATFORM_ADMIN,
          Role.SUPPORT,
        ],
      });
    }

    if (search) {
      query.andWhere(
        `(usuario.name LIKE :search ${CLAUSULA_ESCAPE_LIKE} OR usuario.email LIKE :search ${CLAUSULA_ESCAPE_LIKE} OR usuario.nickname LIKE :search ${CLAUSULA_ESCAPE_LIKE} OR usuario.username LIKE :search ${CLAUSULA_ESCAPE_LIKE})`,
        { search: padraoLike(search) },
      );
    }
    filtrarPorTurma(query, filtros);

    const direction = filtros.sort === 'desc' ? 'DESC' : 'ASC';
    // Contagem antes das junções só de ordenação: não muda o total e fica mais leve.
    const contagem = query.clone();
    // Cada aluno está em no máximo uma turma (PK de turma_aluno é usuario_id): a junção não repete linhas.
    if (filtros.ordenar === 'turma')
      query
        .leftJoin(TurmaAluno, 'ta_ord', 'ta_ord.usuario_id = usuario.id')
        .leftJoin(Turma, 't_ord', 't_ord.id = ta_ord.turma_id');
    if (
      !aplicarOrdenacaoDaGrid(
        query,
        filtros,
        {
          name: 'usuario.name',
          nickname: 'usuario.nickname',
          username: 'usuario.username',
          email: 'usuario.email',
          turma: 't_ord.nome',
          level: 'usuario.level',
          acesso: ULTIMO_ACESSO_SQL('usuario'),
          status: '(usuario.active = 0)',
        },
        'usuario.id',
      )
    )
      query
        .orderBy('usuario.name', direction)
        .addOrderBy('usuario.id', direction);
    // offset/limit (e não skip/take): as junções de turma não repetem linhas e assim a ordem pode ser uma expressão.
    const [usuarios, total] = await Promise.all([
      query
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .getMany(),
      contagem.getCount(),
    ]);
    const turmas = await turmasDosUsuarios(
      this.dataSource.manager,
      usuarios.map((usuario) => usuario.id),
    );

    return {
      items: usuarios.map((usuario) => ({
        ...this.toUsuarioResumo(usuario),
        turma: turmas.get(usuario.id) ?? null,
      })),
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async obterResumoAdministrativo(userId: number) {
    const empresa = await this.getEmpresaDoAdministrador(userId);
    return this.obterResumoAdministrativoDaEmpresa(empresa.id);
  }

  async obterResumoAdministrativoDaEmpresa(empresaId: number) {
    return this.resumoAdministrativo(empresaId);
  }

  async obterResumoAdministrativoDaPlataforma() {
    const [summary, empresasTotal] = await Promise.all([
      this.resumoAdministrativo(),
      this.dataSource.getRepository(Empresa).count(),
    ]);
    return { ...summary, empresasTotal };
  }

  private async resumoAdministrativo(empresaId?: number) {
    const scope = empresaId === undefined ? {} : { empresa_id: empresaId };
    const usuariosAtivos = await this.usuarioRepository.count({
      where: { ...scope, active: true },
    });
    const alunosAtivos = await this.usuarioRepository.count({
      where: { ...scope, role: Role.USER, active: true },
    });
    const usuariosInativos = await this.usuarioRepository.count({
      where: { ...scope, active: false },
    });
    const apelidosPendentes = await this.usuarioRepository
      .createQueryBuilder('usuario')
      .where(
        empresaId === undefined ? '1 = 1' : 'usuario.empresa_id = :empresaId',
        { empresaId },
      )
      .andWhere('usuario.role = :role', { role: Role.USER })
      .andWhere('usuario.nickname_request_status = :status', {
        status: 'pending',
      })
      .andWhere('usuario.nickname_pending IS NOT NULL')
      .getCount();
    const convitesAtivos = await this.conviteRepository
      .createQueryBuilder('convite')
      .where(
        empresaId === undefined ? '1 = 1' : 'convite.empresa_id = :empresaId',
        { empresaId },
      )
      .andWhere('convite.revoked = :revoked', { revoked: false })
      .andWhere('convite.expires_at > :now', { now: new Date() })
      .andWhere('convite.uses < convite.max_uses')
      .getCount();
    const participacao = await this.dataSource
      .createQueryBuilder()
      .select('COUNT(DISTINCT usuarioAula.usuario_id)', 'total')
      .addSelect('COUNT(*)', 'aulasConcluidas')
      .addSelect(
        'COUNT(DISTINCT CASE WHEN usuarioAula.completed_at >= :since THEN usuarioAula.usuario_id END)',
        'alunosRecentes',
      )
      .from(UsuarioAula, 'usuarioAula')
      .innerJoin(Usuario, 'usuario', 'usuario.id = usuarioAula.usuario_id')
      .where(
        empresaId === undefined ? '1 = 1' : 'usuario.empresa_id = :empresaId',
        { empresaId },
      )
      .andWhere('usuario.role = :role', { role: Role.USER })
      .andWhere('usuario.active = :active', { active: true })
      .andWhere('usuarioAula.completed = :completed', { completed: true })
      .setParameter('since', new Date(Date.now() - 7 * 24 * 60 * 60 * 1000))
      .getRawOne<{
        total: string | number;
        aulasConcluidas: string | number;
        alunosRecentes: string | number;
      }>();

    // Apenas conclusões datadas permitem uma leitura histórica confiável.
    const now = new Date();
    const since = new Date(`${getLocalDateKey(now)}T00:00:00-03:00`);
    since.setUTCDate(since.getUTCDate() - 6);
    const dias = await this.dataSource
      .createQueryBuilder()
      .select("DATE_FORMAT(usuarioAula.completed_at, '%Y-%m-%d')", 'dia')
      .addSelect('COUNT(*)', 'total')
      .from(UsuarioAula, 'usuarioAula')
      .innerJoin(Usuario, 'usuario', 'usuario.id = usuarioAula.usuario_id')
      .where(
        empresaId === undefined ? '1 = 1' : 'usuario.empresa_id = :empresaId',
        { empresaId },
      )
      .andWhere('usuario.role = :role', { role: Role.USER })
      .andWhere('usuario.active = :active', { active: true })
      .andWhere('usuarioAula.completed = :completed', { completed: true })
      .andWhere(
        'usuarioAula.completed_at >= :since AND usuarioAula.completed_at <= :now',
        { since, now },
      )
      .groupBy('dia')
      .getRawMany<{ dia: string; total: string | number }>();
    const conclusoesPorDia = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(since);
      date.setUTCDate(date.getUTCDate() + index);
      const dia = getLocalDateKey(date);
      const row = dias.find((item) => String(item.dia).slice(0, 10) === dia);
      return { dia, total: Number(row?.total ?? 0) };
    });

    return {
      usuariosAtivos,
      alunosAtivos,
      usuariosInativos,
      apelidosPendentes,
      convitesAtivos,
      alunosComAulaConcluida: Number(participacao?.total ?? 0),
      aulasConcluidas: Number(participacao?.aulasConcluidas ?? 0),
      alunosComConclusaoRecente: Number(participacao?.alunosRecentes ?? 0),
      conclusoesPorDia,
      atualizadoEm: now.toISOString(),
    };
  }

  async listarApelidosPendentes(
    userId: number,
    filtros: {
      page?: number;
      pageSize?: number;
      search?: string;
      sort?: 'default' | 'asc' | 'desc';
    } & PedidoDeOrdenacao,
  ) {
    const empresa = await this.getEmpresaDoAdministrador(userId);
    return this.listarApelidosPendentesDaEmpresa(empresa.id, filtros);
  }

  async listarApelidosPendentesDaEmpresa(
    empresaId: number,
    filtros: {
      page?: number;
      pageSize?: number;
      search?: string;
      sort?: 'default' | 'asc' | 'desc';
    } & PedidoDeOrdenacao,
  ) {
    const { page, pageSize, search } = this.normalizarFiltrosPaginados(filtros);
    const query = this.usuarioRepository
      .createQueryBuilder('usuario')
      .where('usuario.empresa_id = :empresaId', { empresaId })
      .andWhere('usuario.role = :role', { role: Role.USER })
      .andWhere('usuario.nickname_request_status = :status', {
        status: 'pending',
      })
      .andWhere('usuario.nickname_pending IS NOT NULL');

    if (search) {
      query.andWhere(
        `(usuario.name LIKE :search ${CLAUSULA_ESCAPE_LIKE} OR usuario.email LIKE :search ${CLAUSULA_ESCAPE_LIKE} OR usuario.nickname_pending LIKE :search ${CLAUSULA_ESCAPE_LIKE})`,
        { search: padraoLike(search) },
      );
    }

    const nicknameSort = filtros.sort === 'asc' || filtros.sort === 'desc';
    if (
      !aplicarOrdenacaoDaGrid(
        query,
        filtros,
        {
          nickname: 'usuario.nickname_pending',
          name: 'usuario.name',
          email: 'usuario.email',
        },
        'usuario.id',
      )
    ) {
      query.orderBy(
        nicknameSort ? 'usuario.nickname_pending' : 'usuario.id',
        filtros.sort === 'asc' ? 'ASC' : 'DESC',
      );
      if (nicknameSort) query.addOrderBy('usuario.id', 'ASC');
    }
    const [usuarios, total] = await query
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();

    return {
      items: usuarios.map((usuario) => this.toUsuarioResumo(usuario)),
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async criar(userId: number, dto: CreateConviteDto) {
    const role = papelDoConvite(dto, false);
    const empresa = await this.getEmpresaDoAdministrador(userId);
    return this.criarParaEmpresa(empresa.id, userId, dto, role);
  }

  async criarParaEmpresa(
    empresaId: number,
    userId: number,
    dto: CreateConviteDto,
    role: Role = Role.USER,
  ) {
    const empresa = await this.getEmpresa(empresaId);
    if (empresa.system_key === 'free_trial') {
      throw new BadRequestException(
        'A empresa do teste gratuito não aceita convites',
      );
    }
    const email = dto.email?.trim().toLowerCase() || null;
    // Conta de adulto (gestão) ou aluno; qualquer outro valor vira aluno.
    const roleDoConvite = ehGestao(role) ? role : Role.USER;
    const registrationMode =
      roleDoConvite === Role.USER && dto.registration_mode === 'school_student'
        ? 'school_student'
        : 'legacy_email';

    if (registrationMode === 'school_student' && email) {
      throw new BadRequestException(
        'Convites escolares mínimos não devem armazenar e-mail do aluno',
      );
    }

    if (roleDoConvite === Role.ADMIN && !email) {
      throw new BadRequestException(
        'Convites de administrador exigem um e-mail',
      );
    }
    if (roleDoConvite === Role.TEACHER && !email) {
      throw new BadRequestException('Convites de professor exigem um e-mail');
    }
    if (roleDoConvite === Role.COORDINATOR && !email) {
      throw new BadRequestException('Convites de coordenação exigem um e-mail');
    }
    if (roleDoConvite === Role.SUPPORT && !email) {
      throw new BadRequestException('Convites de suporte exigem um e-mail');
    }
    if (roleDoConvite === Role.PLATFORM_ADMIN)
      throw new BadRequestException(
        'Administrador da plataforma não é criado por convite',
      );
    if (dto.turma_id !== undefined) {
      if (roleDoConvite !== Role.USER)
        throw new BadRequestException('Turma só vale para convite de aluno');
      const turma = await this.dataSource.getRepository(Turma).findOne({
        where: { id: dto.turma_id, empresa_id: empresaId, ativa: true },
      });
      if (!turma)
        throw new BadRequestException('Selecione uma turma ativa desta escola');
    }

    if (email && (await this.usuarioRepository.findOne({ where: { email } }))) {
      throw new BadRequestException(
        'Este e-mail já possui um acesso cadastrado',
      );
    }

    const token = randomBytes(32).toString('base64url');
    const validadeDias = dto.validade_dias ?? 7;
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + validadeDias);

    const convite = this.conviteRepository.create({
      token_hash: this.hashToken(token),
      email,
      empresa_id: empresaId,
      criado_por_id: userId,
      expires_at: expiresAt,
      max_uses:
        roleDoConvite !== Role.USER || registrationMode === 'school_student'
          ? 1
          : (dto.max_uses ?? 1),
      role: roleDoConvite,
      registration_mode: registrationMode,
    });
    const turmaId = dto.turma_id;
    const saved =
      turmaId === undefined
        ? await this.conviteRepository.save(convite)
        : await this.dataSource.transaction(async (manager) => {
            const ativa = await manager.getRepository(Turma).findOne({
              where: { id: turmaId, empresa_id: empresaId, ativa: true },
              lock: { mode: 'pessimistic_write' },
            });
            if (!ativa)
              throw new BadRequestException(
                'Selecione uma turma ativa desta escola',
              );
            const criado = await manager.getRepository(Convite).save(convite);
            await manager
              .getRepository(ConviteTurma)
              .insert({ convite_id: criado.id, turma_id: turmaId });
            return criado;
          });
    await this.adminAuditService.registrar({
      empresaId,
      atorId: userId,
      acao: 'convite.criado',
      alvoTipo: 'convite',
      alvoId: saved.id,
      detalhes: { email: saved.email, role: saved.role },
    });

    return {
      convite: this.toResumo(saved),
      token,
    };
  }

  async listar(userId: number) {
    const empresa = await this.getEmpresaDoAdministrador(userId);
    return this.listarDaEmpresa(empresa.id);
  }

  async listarDaEmpresa(empresaId: number) {
    const convites = await this.conviteRepository.find({
      where: { empresa_id: empresaId },
      order: { created_at: 'DESC' },
    });
    return convites.map((convite) => this.toResumo(convite));
  }

  async listarPaginados(userId: number, filtros: ConviteFiltros) {
    const empresa = await this.getEmpresaDoAdministrador(userId);
    return this.listarPaginadosDaEmpresa(empresa.id, filtros);
  }

  async listarPaginadosDaEmpresa(empresaId: number, filtros: ConviteFiltros) {
    const { page, pageSize, search } = this.normalizarFiltrosPaginados(filtros);
    const direction = filtros.sort === 'asc' ? 'ASC' : 'DESC';
    const query = this.conviteRepository
      .createQueryBuilder('convite')
      .where('convite.empresa_id = :empresaId', { empresaId });
    if (search)
      query.andWhere(`convite.email LIKE :search ${CLAUSULA_ESCAPE_LIKE}`, {
        search: padraoLike(search),
      });
    // Agora como parâmetro: o TypeORM grava as datas no fuso da conexão, que pode não ser o do servidor.
    if (filtros.ordenar === 'status')
      query.setParameter('agoraConvite', new Date());
    if (
      !aplicarOrdenacaoDaGrid(
        query,
        filtros,
        {
          recipient: 'convite.email',
          status:
            'CASE WHEN convite.revoked = 1 THEN 2 WHEN convite.expires_at <= :agoraConvite THEN 1 WHEN convite.uses >= convite.max_uses THEN 3 ELSE 0 END',
        },
        'convite.id',
      )
    )
      query
        .orderBy('convite.created_at', direction)
        .addOrderBy('convite.id', direction);
    const [convites, total] = await query
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    return {
      items: convites.map((convite) => this.toResumo(convite)),
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async revogar(userId: number, conviteId: number) {
    const empresa = await this.getEmpresaDoAdministrador(userId);
    return this.revogarDaEmpresa(empresa.id, conviteId, userId);
  }

  async revogarDaEmpresa(
    empresaId: number,
    conviteId: number,
    atorId?: number,
  ) {
    const convite = await this.conviteRepository.findOne({
      where: { id: conviteId, empresa_id: empresaId },
    });
    if (!convite) throw new NotFoundException('Convite não encontrado');

    convite.revoked = true;
    await this.conviteRepository.save(convite);
    if (atorId)
      await this.adminAuditService.registrar({
        empresaId,
        atorId,
        acao: 'convite.revogado',
        alvoTipo: 'convite',
        alvoId: convite.id,
        detalhes: { email: convite.email },
      });
    return this.toResumo(convite);
  }

  async consultarPublico(token: string) {
    const convite = await this.getConviteValido(token, true);
    return {
      empresa_nome: convite.empresa.nome,
      email: convite.email,
      role: convite.role,
      registration_mode: convite.registration_mode ?? 'legacy_email',
      expires_at: convite.expires_at,
    };
  }

  async completarCadastro(token: string, dto: CompleteCadastroConviteDto) {
    return this.registrationService.startInvite(token, dto);
  }

  async aprovarApelido(userId: number, usuarioId: number) {
    const empresa = await this.getEmpresaDoAdministrador(userId);
    return this.aprovarApelidoDaEmpresa(empresa.id, usuarioId, userId);
  }

  async aprovarApelidoDaEmpresa(
    empresaId: number,
    usuarioId: number,
    atorId?: number,
  ) {
    const usuario = await this.getUsuarioDaEmpresa(empresaId, usuarioId);
    if (usuario.role !== Role.USER) {
      throw new BadRequestException(
        'Usuários de gerência não podem ter apelidos no ranking',
      );
    }
    if (!usuario.nickname_pending) {
      throw new BadRequestException('Não há apelido pendente para aprovar');
    }

    const apelido = usuario.nickname_pending;
    await ensurePendingRankingSeasonsClosed(
      this.usuarioRepository.manager.connection,
    );
    usuario.nickname = apelido;
    usuario.nickname_pending = null;
    usuario.nickname_request_status = 'approved';
    await this.usuarioRepository.update(
      { id: usuarioId, empresa_id: empresaId },
      {
        nickname: apelido,
        nickname_pending: null,
        nickname_request_status: 'approved',
      },
    );
    if (atorId)
      await this.adminAuditService.registrar({
        empresaId,
        atorId,
        acao: 'apelido.aprovado',
        alvoTipo: 'usuario',
        alvoId: usuario.id,
        detalhes: { apelido },
      });
    this.notificarApelidoDecidido(empresaId, usuarioId, true, apelido);
    return this.toUsuarioResumo(usuario);
  }

  async rejeitarApelido(userId: number, usuarioId: number) {
    const empresa = await this.getEmpresaDoAdministrador(userId);
    return this.rejeitarApelidoDaEmpresa(empresa.id, usuarioId, userId);
  }

  async rejeitarApelidoDaEmpresa(
    empresaId: number,
    usuarioId: number,
    atorId?: number,
  ) {
    const usuario = await this.getUsuarioDaEmpresa(empresaId, usuarioId);
    if (usuario.role !== Role.USER) {
      throw new BadRequestException(
        'Usuários de gerência não podem ter apelidos no ranking',
      );
    }
    if (!usuario.nickname_pending) {
      throw new BadRequestException('Não há apelido pendente para rejeitar');
    }

    const apelido = usuario.nickname_pending;
    usuario.nickname_pending = null;
    usuario.nickname_request_status = 'rejected';
    await this.usuarioRepository.update(
      { id: usuarioId, empresa_id: empresaId },
      { nickname_pending: null, nickname_request_status: 'rejected' },
    );
    if (atorId)
      await this.adminAuditService.registrar({
        empresaId,
        atorId,
        acao: 'apelido.rejeitado',
        alvoTipo: 'usuario',
        alvoId: usuario.id,
        detalhes: { apelido },
      });
    this.notificarApelidoDecidido(empresaId, usuarioId, false, apelido);
    return this.toUsuarioResumo(usuario);
  }

  /** Avisa o aluno da decisão e atualiza o resumo de pendentes dos admins (best-effort, após salvar). */
  private notificarApelidoDecidido(
    empresaId: number,
    usuarioId: number,
    aprovado: boolean,
    apelido: string,
  ) {
    this.eventEmitter.emit(NOTIFICATION_EVENTS.apelidoDecidido, {
      usuarioId,
      aprovado,
      apelido,
    });
    this.eventEmitter.emit(NOTIFICATION_EVENTS.apelidoSolicitado, {
      empresaId,
    });
  }

  async inativarUsuario(userId: number, usuarioId: number, motivo: string) {
    const empresa = await this.getEmpresaDoAdministrador(userId);
    return this.inativarUsuarioDaEmpresa(empresa.id, userId, usuarioId, motivo);
  }

  /** Inativa ou reativa vários usuários; cada um segue as mesmas regras e auditoria da ação individual. */
  async alterarAtivoEmLote(
    userId: number,
    ids: number[],
    ativar: boolean,
    motivo: string,
  ) {
    const empresa = await this.getEmpresaDoAdministrador(userId);
    const unicos = [...new Set(ids)];
    const resultado = {
      alterados: [] as number[],
      falhas: [] as { id: number; motivo: string }[],
    };
    for (const id of unicos) {
      try {
        await this.alterarAtivo(id, userId, empresa.id, ativar, motivo);
        resultado.alterados.push(id);
      } catch (erro) {
        resultado.falhas.push({
          id,
          motivo: this.motivoDaFalha(erro, id),
        });
      }
    }
    return resultado;
  }

  async reativarUsuario(userId: number, usuarioId: number, motivo: string) {
    const empresa = await this.getEmpresaDoAdministrador(userId);
    return this.reativarUsuarioDaEmpresa(empresa.id, userId, usuarioId, motivo);
  }

  async emitirLinkRedefinicaoAluno(atorId: number, usuarioId: number) {
    const empresa = await this.getEmpresaDoAdministrador(atorId);
    return this.emitirLinkRedefinicaoAlunoDaEmpresa(
      empresa.id,
      atorId,
      usuarioId,
    );
  }

  /** Usado também pelo professor da turma, que já foi autorizado pelo escopo da turma. */
  async emitirLinkRedefinicaoAlunoDaEmpresa(
    empresaId: number,
    atorId: number,
    usuarioId: number,
  ) {
    const empresa = { id: empresaId };
    const link = await this.dataSource.transaction(async (manager) => {
      const usuario = await manager.findOne(Usuario, {
        where: { id: usuarioId, empresa_id: empresa.id, role: Role.USER },
        lock: { mode: 'pessimistic_write' },
      });
      if (
        !usuario?.active ||
        usuario.email !== null ||
        !(usuario.username || usuario.login_code)
      ) {
        throw new NotFoundException('Aluno não encontrado nesta escola');
      }

      const resetToken = randomBytes(32).toString('base64url');
      usuario.password_reset_token_hash = this.hashToken(resetToken);
      usuario.password_reset_expires_at = new Date(Date.now() + 20 * 60 * 1000);
      usuario.session_version = (usuario.session_version ?? 0) + 1;
      await manager.save(Usuario, usuario);
      await manager.save(AdminAuditEvent, {
        empresa_id: empresa.id,
        ator_id: atorId,
        acao: 'aluno.link_redefinicao_emitido',
        alvo_tipo: 'usuario',
        alvo_id: usuario.id,
        detalhes: { expira_em_minutos: 20 },
      });

      return {
        reset_token: resetToken,
        expires_at: usuario.password_reset_expires_at,
      };
    });
    this.eventEmitter.emit(ACCOUNT_CHANGED_EVENT, { userId: usuarioId });
    return link;
  }

  async inativarUsuarioDaEmpresa(
    empresaId: number,
    atorId: number,
    usuarioId: number,
    motivo: string,
  ) {
    return this.alterarAtivo(usuarioId, atorId, empresaId, false, motivo);
  }

  async reativarUsuarioDaEmpresa(
    empresaId: number,
    atorId: number,
    usuarioId: number,
    motivo: string,
  ) {
    return this.alterarAtivo(usuarioId, atorId, empresaId, true, motivo);
  }

  async inativarUsuarioGlobal(
    atorId: number,
    usuarioId: number,
    motivo: string,
  ) {
    const usuario = await this.usuarioRepository.findOne({
      where: { id: usuarioId },
    });
    if (!usuario) throw new NotFoundException('Usuário não encontrado');
    return this.alterarAtivo(
      usuarioId,
      atorId,
      usuario.empresa_id,
      false,
      motivo,
    );
  }

  async reativarUsuarioGlobal(
    atorId: number,
    usuarioId: number,
    motivo: string,
  ) {
    const usuario = await this.usuarioRepository.findOne({
      where: { id: usuarioId },
    });
    if (!usuario) throw new NotFoundException('Usuário não encontrado');
    if (!usuario.empresa_id) {
      throw new BadRequestException(
        'Somente contas vinculadas a uma escola podem ser reativadas por aqui',
      );
    }
    return this.alterarAtivo(
      usuarioId,
      atorId,
      usuario.empresa_id,
      true,
      motivo,
    );
  }

  /** Plataforma: inativa ou reativa usuários de qualquer escola, cada um com as regras da ação individual. */
  async alterarAtivoGlobalEmLote(
    atorId: number,
    ids: number[],
    ativar: boolean,
    motivo: string,
  ) {
    const resultado = {
      alterados: [] as number[],
      falhas: [] as { id: number; motivo: string }[],
    };
    for (const id of [...new Set(ids)]) {
      try {
        await (ativar
          ? this.reativarUsuarioGlobal(atorId, id, motivo)
          : this.inativarUsuarioGlobal(atorId, id, motivo));
        resultado.alterados.push(id);
      } catch (erro) {
        resultado.falhas.push({
          id,
          motivo: this.motivoDaFalha(erro, id),
        });
      }
    }
    return resultado;
  }

  /** Falha de um item do lote: regra de negócio volta como veio; erro inesperado fica no log e não vai para a tela. */
  private motivoDaFalha(erro: unknown, id: number) {
    if (erro instanceof HttpException) return erro.message;
    this.logger.error(
      `Falha inesperada ao alterar o status do usuário ${id}: ${erroParaLog(erro)}`,
    );
    return 'Falha inesperada';
  }

  private async getEmpresaDoAdministrador(userId: number) {
    const usuario = await this.usuarioRepository.findOne({
      where: { id: userId },
    });
    if (!usuario?.empresa_id) {
      throw new NotFoundException(
        'Empresa não encontrada para este administrador',
      );
    }
    // Pessoas e convites da escola são só da direção (coordenação não gere usuários).
    if (usuario.role && usuario.role !== Role.ADMIN)
      throw new ForbiddenException('Acesso indisponível');

    return this.getEmpresa(usuario.empresa_id);
  }

  private normalizarFiltrosPaginados(filtros: {
    page?: number;
    pageSize?: number;
    search?: string;
  }) {
    return {
      page: Number.isFinite(filtros.page)
        ? Math.max(1, Math.floor(filtros.page as number))
        : 1,
      pageSize: Number.isFinite(filtros.pageSize)
        ? Math.min(100, Math.max(1, Math.floor(filtros.pageSize as number)))
        : 25,
      search: filtros.search?.trim().slice(0, 100),
    };
  }

  private async getEmpresa(empresaId: number) {
    const empresa = await this.empresaRepository.findOne({
      where: { id: empresaId },
    });
    if (!empresa) throw new NotFoundException('Empresa não encontrada');
    return empresa;
  }

  private async getUsuarioDaEmpresa(empresaId: number, usuarioId: number) {
    const usuario = await this.usuarioRepository.findOne({
      where: { id: usuarioId, empresa_id: empresaId },
    });
    if (!usuario)
      throw new NotFoundException('Usuário não encontrado nesta turma');
    return usuario;
  }

  /** Empresa (instituição) à qual o usuário está vinculado, para a ficha do admin. */
  private async empresaVinculada(
    empresaId: number | null | undefined,
  ): Promise<{ id: number; nome: string } | null> {
    if (!empresaId) return null;
    const empresa = await this.empresaRepository.findOne({
      where: { id: empresaId },
      select: { id: true, nome: true },
    });
    return empresa ? { id: empresa.id, nome: empresa.nome } : null;
  }

  private toUsuarioResumo(usuario: Usuario) {
    return {
      id: usuario.id,
      name: usuario.name,
      email: usuario.email,
      username: usuario.username ?? null,
      phone: usuario.role === Role.USER ? null : (usuario.phone ?? null),
      login_method: usuario.username
        ? 'username'
        : usuario.login_code
          ? 'school_code'
          : 'email',
      role: usuario.role,
      level: usuario.level,
      active: usuario.active,
      nickname: usuario.nickname,
      nickname_pending: usuario.nickname_pending,
      nickname_request_status: usuario.nickname_request_status,
      mfa_ativo: !!usuario.mfa_enabled_at,
      mfa_recuperacao_pendente: !!usuario.mfa_reset_required,
    };
  }

  private async alterarAtivo(
    usuarioId: number,
    atorId: number,
    empresaId: number | null,
    active: boolean,
    motivo: string,
  ) {
    const motivoNormalizado = motivo?.trim();
    if (
      !motivoNormalizado ||
      motivoNormalizado.length < 5 ||
      motivoNormalizado.length > 300
    ) {
      throw new BadRequestException(
        'Informe um motivo entre 5 e 300 caracteres',
      );
    }

    const usuario = await this.dataSource.transaction(async (manager) => {
      if (empresaId) {
        const empresa = await manager.findOne(Empresa, {
          where: { id: empresaId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!empresa) throw new NotFoundException('Empresa não encontrada');
      }

      const target = await manager.findOne(Usuario, {
        where: empresaId
          ? { id: usuarioId, empresa_id: empresaId }
          : { id: usuarioId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!target) throw new NotFoundException('Usuário não encontrado');
      if (target.id === atorId) {
        throw new BadRequestException(
          'Você não pode alterar o status da própria conta',
        );
      }
      if (target.role === Role.PLATFORM_ADMIN) {
        throw new BadRequestException(
          'Contas de administrador da plataforma não podem ser inativadas aqui',
        );
      }
      // Suporte só é inativado pela plataforma (rota global, sem empresa).
      if (target.role === Role.SUPPORT && empresaId) {
        throw new NotFoundException('Usuário não encontrado');
      }
      if (target.active === active) {
        throw new BadRequestException(
          active
            ? 'Este usuário já está ativo'
            : 'Este usuário já está inativo',
        );
      }
      if (!active && target.role === Role.ADMIN && empresaId) {
        const adminsAtivos = await manager.count(Usuario, {
          where: { empresa_id: empresaId, role: Role.ADMIN, active: true },
        });
        if (adminsAtivos <= 1) {
          throw new BadRequestException(
            'A escola precisa manter ao menos um administrador ativo',
          );
        }
      }

      target.active = active;
      target.session_version = (target.session_version ?? 0) + 1;
      await manager.save(Usuario, target);
      if (empresaId) {
        await manager.save(AdminAuditEvent, {
          empresa_id: empresaId,
          ator_id: atorId,
          acao: active ? 'usuario.reativado' : 'usuario.inativado',
          alvo_tipo: 'usuario',
          alvo_id: target.id,
          detalhes: {
            email: target.email,
            role: target.role,
            motivo: motivoNormalizado,
          },
        });
      }
      return target;
    });

    this.eventEmitter.emit(active ? 'usuario.reativado' : 'usuario.inativado', {
      userId: usuario.id,
    });
    return this.toUsuarioResumo(usuario);
  }

  private async getConviteValido(token: string, incluirEmpresa = false) {
    const convite = await this.conviteRepository.findOne({
      where: { token_hash: this.hashToken(token) },
      relations: incluirEmpresa ? ['empresa'] : [],
    });
    if (!convite || !this.estaValido(convite)) {
      throw new NotFoundException('Convite inválido, expirado ou já utilizado');
    }
    return convite;
  }

  private estaValido(convite: Convite) {
    return (
      !convite.revoked &&
      convite.uses < convite.max_uses &&
      convite.expires_at > new Date()
    );
  }

  private hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private toResumo(convite: Convite) {
    const now = new Date();
    const status = convite.revoked
      ? 'revogado'
      : convite.expires_at <= now
        ? 'expirado'
        : convite.uses >= convite.max_uses
          ? 'utilizado'
          : 'ativo';

    return {
      id: convite.id,
      email: convite.email,
      expires_at: convite.expires_at,
      max_uses: convite.max_uses,
      uses: convite.uses,
      role: convite.role,
      registration_mode: convite.registration_mode ?? 'legacy_email',
      status,
      created_at: convite.created_at,
    };
  }
}
