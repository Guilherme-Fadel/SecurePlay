import {
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, EntityManager, In } from 'typeorm';
import { Role } from '../auth/roles.enum';
import { Usuario } from '../usuario/usuario.entity';
import { Empresa } from '../empresa/empresa.entity';
import { Turma } from '../turma/entities/turma.entity';
import { TurmaAluno } from '../turma/entities/turma-aluno.entity';
import { TurmaAcessoService } from '../turma/turma-acesso.service';
import { AdminAuditService } from '../admin/admin-audit.service';
import { NOTIFICATION_EVENTS } from '../notification/notification-events';
import type { CertificadoEmitidoPayload } from '../notification/notification-events';
import { getLocalDateKey } from '../common/utils/date.utils';
import { erroParaLog } from '../common/utils/erro-log';
import { Certificado } from './certificado.entity';
import {
  gerarCodigo,
  iniciais,
  nomeNoCertificado,
  normalizarCodigo,
} from './certificado-codigo';

export const CERTIFICADO_NAO_ENCONTRADO = 'Certificado não encontrado';
export const ALUNO_NAO_ENCONTRADO = 'Aluno não encontrado';
export const CERTIFICADO_INDISPONIVEL =
  'O certificado sai quando todas as aulas do módulo forem concluídas';

/** Linha da consulta de progresso por módulo (o driver pode devolver número como texto). */
export interface ProgressoDoModulo {
  modulo_id: number | string;
  titulo: string;
  total: number | string;
  feitas: number | string | null;
  ultima: Date | string | null;
}

export interface ModuloConcluido {
  moduloId: number;
  titulo: string;
  concluidoEm: Date | null;
}

/**
 * Elegível = módulo ativo com ao menos uma aula ativa e todas as aulas ativas
 * concluídas pelo aluno. Mesma contagem do bônus de módulo (AulaService).
 */
export function modulosConcluidos(
  linhas: ProgressoDoModulo[],
): ModuloConcluido[] {
  return linhas
    .filter((linha) => {
      const total = Number(linha.total);
      return total > 0 && Number(linha.feitas ?? 0) >= total;
    })
    .map((linha) => ({
      moduloId: Number(linha.modulo_id),
      titulo: String(linha.titulo),
      concluidoEm: linha.ultima ? new Date(linha.ultima) : null,
    }));
}

/** Aulas ativas de módulos ativos contra as aulas concluídas pelo aluno. */
const SQL_PROGRESSO = `SELECT a.modulo_id AS modulo_id, m.title AS titulo,
  COUNT(a.id) AS total, COUNT(ua.id) AS feitas, MAX(ua.completed_at) AS ultima
  FROM aula a
  INNER JOIN modulo m ON m.id = a.modulo_id AND m.active = TRUE
  LEFT JOIN usuario_aula ua
    ON ua.aula_id = a.id AND ua.usuario_id = ? AND ua.completed = TRUE
  WHERE a.active = TRUE`;

export interface CertificadoVisao {
  id: number;
  codigo: string;
  modulo_id: number;
  nome_aluno: string;
  turma_nome: string | null;
  escola_nome: string | null;
  modulo_titulo: string;
  concluido_em: Date;
  emitido_em: Date;
  revogado: boolean;
  revogado_em: Date | null;
}

export interface VerificacaoPublica {
  codigo: string;
  situacao: 'valido' | 'revogado';
  modulo: string;
  escola: string | null;
  /** AAAA-MM-DD no horário de Brasília. */
  concluido_em: string;
  iniciais: string;
}

function visao(certificado: Certificado): CertificadoVisao {
  return {
    id: certificado.id,
    codigo: certificado.codigo,
    modulo_id: certificado.modulo_id,
    nome_aluno: certificado.nome_aluno,
    turma_nome: certificado.turma_nome,
    escola_nome: certificado.escola_nome,
    modulo_titulo: certificado.modulo_titulo,
    concluido_em: certificado.concluido_em,
    emitido_em: certificado.emitido_em,
    revogado: !!certificado.revogado_em,
    revogado_em: certificado.revogado_em,
  };
}

const TENTATIVAS_CODIGO = 5;

/**
 * Emissão e consulta de certificados de módulo. Emitir é idempotente: a linha do
 * usuário fica travada (a mesma trava da conclusão de aula) e o índice único
 * aluno+módulo garante um certificado só.
 */
@Injectable()
export class CertificadoService {
  private readonly logger = new Logger(CertificadoService.name);

  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly acesso: TurmaAcessoService,
    private readonly auditoria: AdminAuditService,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  private async concluidosSemCertificado(
    manager: EntityManager,
    usuarioId: number,
    moduloId?: number,
  ): Promise<ModuloConcluido[]> {
    const sql =
      moduloId === undefined
        ? `${SQL_PROGRESSO} GROUP BY a.modulo_id, m.title`
        : `${SQL_PROGRESSO} AND a.modulo_id = ? GROUP BY a.modulo_id, m.title`;
    const parametros =
      moduloId === undefined ? [usuarioId] : [usuarioId, moduloId];
    const concluidos = modulosConcluidos(
      await manager.query<ProgressoDoModulo[]>(sql, parametros),
    );
    if (!concluidos.length) return [];
    const emitidos = await manager.getRepository(Certificado).find({
      select: { id: true, modulo_id: true },
      where: {
        usuario_id: usuarioId,
        modulo_id: In(concluidos.map((m) => m.moduloId)),
      },
    });
    const jaTem = new Set(emitidos.map((c) => c.modulo_id));
    return concluidos.filter((m) => !jaTem.has(m.moduloId));
  }

  /** Turma ativa e escola no momento da emissão (nomes congelados no certificado). */
  private async contexto(manager: EntityManager, usuario: Usuario) {
    const vinculo = await manager
      .getRepository(TurmaAluno)
      .findOne({ where: { usuario_id: usuario.id } });
    const turma = vinculo
      ? await manager
          .getRepository(Turma)
          .findOne({ where: { id: vinculo.turma_id, ativa: true } })
      : null;
    const escola = usuario.empresa_id
      ? await manager
          .getRepository(Empresa)
          .findOne({ where: { id: usuario.empresa_id } })
      : null;
    return {
      turma_nome: turma?.nome ?? null,
      escola_nome: escola?.nome ?? null,
    };
  }

  private async codigoLivre(manager: EntityManager): Promise<string> {
    const repo = manager.getRepository(Certificado);
    for (let i = 0; i < TENTATIVAS_CODIGO; i++) {
      const codigo = gerarCodigo();
      if (!(await repo.exists({ where: { codigo } }))) return codigo;
    }
    throw new Error('Não foi possível gerar um código de certificado livre');
  }

  /**
   * Emite os certificados que faltam (todos ou de um módulo). Sem pendência, não
   * abre transação; com pendência, trava a linha do usuário e confere de novo.
   * Devolve só os certificados criados agora; o aviso no sino sai após o commit.
   */
  async emitirPendentes(
    usuarioId: number,
    moduloId?: number,
  ): Promise<Certificado[]> {
    const pendentes = await this.concluidosSemCertificado(
      this.dataSource.manager,
      usuarioId,
      moduloId,
    );
    if (!pendentes.length) return [];
    const novos = await this.dataSource.transaction(async (manager) => {
      const usuario = await manager
        .getRepository(Usuario)
        .createQueryBuilder('u')
        .setLock('pessimistic_write')
        .where('u.id = :id', { id: usuarioId })
        .getOne();
      if (!usuario || !usuario.active || usuario.anonimizado_em) return [];
      const faltam = await this.concluidosSemCertificado(
        manager,
        usuarioId,
        moduloId,
      );
      if (!faltam.length) return [];
      const extra = await this.contexto(manager, usuario);
      const repo = manager.getRepository(Certificado);
      const criados: Certificado[] = [];
      for (const modulo of faltam) {
        const agora = new Date();
        criados.push(
          await repo.save(
            repo.create({
              usuario_id: usuarioId,
              modulo_id: modulo.moduloId,
              codigo: await this.codigoLivre(manager),
              nome_aluno: nomeNoCertificado(usuario),
              ...extra,
              modulo_titulo: modulo.titulo.slice(0, 150),
              concluido_em: modulo.concluidoEm ?? agora,
              emitido_em: agora,
              revogado_em: null,
            }),
          ),
        );
      }
      return criados;
    });
    for (const certificado of novos) this.avisar(certificado);
    return novos;
  }

  /** Best-effort: chamado logo depois de concluir uma aula; falha nunca desfaz a conclusão. */
  async emitirAoConcluir(usuarioId: number, moduloId: number): Promise<void> {
    try {
      await this.emitirPendentes(usuarioId, moduloId);
    } catch (error) {
      this.logger.warn(
        `Certificado não emitido na conclusão (módulo ${moduloId}): ${erroParaLog(error)}`,
      );
    }
  }

  /** Leitura nunca falha por causa da emissão: o que já existe continua aparecendo. */
  private async emitirSemFalhar(usuarioId: number, moduloId?: number) {
    try {
      await this.emitirPendentes(usuarioId, moduloId);
    } catch (error) {
      this.logger.warn(
        `Emissão sob demanda de certificado falhou: ${erroParaLog(error)}`,
      );
    }
  }

  private avisar(certificado: Certificado): void {
    try {
      const payload: CertificadoEmitidoPayload = {
        usuarioId: certificado.usuario_id,
        certificadoId: certificado.id,
        moduloId: certificado.modulo_id,
        modulo: certificado.modulo_titulo,
      };
      this.events?.emit(NOTIFICATION_EVENTS.certificadoEmitido, payload);
    } catch {
      // best-effort
    }
  }

  private listar(usuarioId: number) {
    return this.dataSource.getRepository(Certificado).find({
      where: { usuario_id: usuarioId },
      order: { concluido_em: 'DESC', id: 'DESC' },
    });
  }

  // ---- Aluno: só os próprios certificados ----

  async meus(usuarioId: number): Promise<CertificadoVisao[]> {
    await this.emitirSemFalhar(usuarioId);
    return (await this.listar(usuarioId)).map(visao);
  }

  async meu(usuarioId: number, id: number): Promise<CertificadoVisao> {
    const certificado = await this.dataSource
      .getRepository(Certificado)
      .findOne({ where: { id, usuario_id: usuarioId } });
    if (!certificado) throw new NotFoundException(CERTIFICADO_NAO_ENCONTRADO);
    return visao(certificado);
  }

  async meuDoModulo(
    usuarioId: number,
    moduloId: number,
  ): Promise<CertificadoVisao> {
    await this.emitirSemFalhar(usuarioId, moduloId);
    const certificado = await this.dataSource
      .getRepository(Certificado)
      .findOne({ where: { usuario_id: usuarioId, modulo_id: moduloId } });
    if (!certificado) throw new NotFoundException(CERTIFICADO_INDISPONIVEL);
    return visao(certificado);
  }

  // ---- Gestão: alunos das turmas/escola no escopo; fora dele, 404 ----

  /**
   * Plataforma vê qualquer aluno; admin da escola, alunos da própria escola;
   * professor, alunos de turma em que está vinculado (TurmaAcessoService).
   */
  private async assertAlunoNoEscopo(
    atorId: number,
    usuarioId: number,
    mensagem: string,
  ): Promise<Usuario> {
    const naoEncontrado = new NotFoundException(mensagem);
    const ator = await this.acesso.carregarAtor(atorId);
    const aluno = await this.dataSource
      .getRepository(Usuario)
      .findOne({ where: { id: usuarioId } });
    if (!aluno) throw naoEncontrado;
    if (ator.role === Role.PLATFORM_ADMIN) return aluno;
    if (ator.empresa_id === null || aluno.empresa_id !== ator.empresa_id)
      throw naoEncontrado;
    if (ator.role === Role.ADMIN) return aluno;
    if (ator.role !== Role.TEACHER) throw naoEncontrado;
    const vinculo = await this.dataSource
      .getRepository(TurmaAluno)
      .findOne({ where: { usuario_id: usuarioId } });
    if (!vinculo) throw naoEncontrado;
    try {
      await this.acesso.assertPodeEditarJornada(ator, vinculo.turma_id);
    } catch (error) {
      if (error instanceof NotFoundException) throw naoEncontrado;
      throw error;
    }
    return aluno;
  }

  async doAluno(atorId: number, usuarioId: number) {
    await this.assertAlunoNoEscopo(atorId, usuarioId, ALUNO_NAO_ENCONTRADO);
    await this.emitirSemFalhar(usuarioId);
    return (await this.listar(usuarioId)).map(visao);
  }

  async abrirNaGestao(atorId: number, id: number): Promise<CertificadoVisao> {
    const certificado = await this.dataSource
      .getRepository(Certificado)
      .findOne({ where: { id } });
    if (!certificado) throw new NotFoundException(CERTIFICADO_NAO_ENCONTRADO);
    await this.assertAlunoNoEscopo(
      atorId,
      certificado.usuario_id,
      CERTIFICADO_NAO_ENCONTRADO,
    );
    return visao(certificado);
  }

  /** Só a plataforma revoga. Revogar de novo não muda a data da primeira revogação. */
  async revogar(atorId: number, id: number): Promise<CertificadoVisao> {
    const ator = await this.acesso.carregarAtor(atorId);
    if (ator.role !== Role.PLATFORM_ADMIN)
      throw new ForbiddenException('Acesso negado');
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Certificado);
      const certificado = await repo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!certificado) throw new NotFoundException(CERTIFICADO_NAO_ENCONTRADO);
      if (certificado.revogado_em) return visao(certificado);
      certificado.revogado_em = new Date();
      await repo.update(certificado.id, {
        revogado_em: certificado.revogado_em,
      });
      const aluno = await manager
        .getRepository(Usuario)
        .findOne({ where: { id: certificado.usuario_id } });
      if (aluno?.empresa_id)
        await this.auditoria.registrar(
          {
            empresaId: aluno.empresa_id,
            atorId: ator.id,
            acao: 'certificado.revogado',
            alvoTipo: 'certificado',
            alvoId: certificado.id,
            detalhes: {
              codigo: certificado.codigo,
              modulo_id: certificado.modulo_id,
            },
          },
          manager,
        );
      return visao(certificado);
    });
  }

  // ---- Público: verificação pelo código, só com iniciais ----

  async verificar(codigoInformado: string): Promise<VerificacaoPublica> {
    const codigo = normalizarCodigo(codigoInformado);
    if (!codigo) throw new NotFoundException(CERTIFICADO_NAO_ENCONTRADO);
    const certificado = await this.dataSource
      .getRepository(Certificado)
      .findOne({ where: { codigo } });
    if (!certificado) throw new NotFoundException(CERTIFICADO_NAO_ENCONTRADO);
    return {
      codigo: certificado.codigo,
      situacao: certificado.revogado_em ? 'revogado' : 'valido',
      modulo: certificado.modulo_titulo,
      escola: certificado.escola_nome,
      concluido_em: getLocalDateKey(new Date(certificado.concluido_em)),
      iniciais: iniciais(certificado.nome_aluno),
    };
  }
}
