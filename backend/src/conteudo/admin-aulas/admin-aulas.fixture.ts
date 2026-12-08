import { DataSource } from 'typeorm';
import { Empresa } from '../../empresa/empresa.entity';
import { Usuario } from '../../usuario/usuario.entity';
import { AdminAuditEvent } from '../../admin/entities/admin-audit-event.entity';
import { AdminAuditService } from '../../admin/admin-audit.service';
import { Role } from '../../auth/roles.enum';
import { Modulo } from '../modulo/modulo.entity';
import { Aula, AulaType } from '../aula/aula.entity';
import { AulaQuiz } from '../aula-quiz/aula-quiz.entity';
import { UsuarioAula } from '../usuario-aula/usuario-aula.entity';
import { AulaVersao } from '../aula-versao/aula-versao.entity';
import type { AulaDocumento } from '../aula-documento/aula-documento.contrato';
import { AdminAulasService } from './admin-aulas.service';
import { AdminAulasPublicacaoService } from './admin-aulas-publicacao.service';
import { AdminModulosService } from './admin-modulos.service';
import { TurmaModulo } from '../../turma/entities/turma-modulo.entity';
import { AuditoriaAulas } from './admin-aulas.suporte';
import { AulaBncc } from '../bncc/aula-bncc.entity';
import { BnccHabilidade } from '../bncc/bncc-habilidade.entity';
import { BnccService } from '../bncc/bncc.service';
import { PlanoAulaVersao } from '../plano-aula/plano-aula-versao.entity';
import { PlanoAulaService } from '../plano-aula/plano-aula.service';

/**
 * Integração com MySQL descartável e migrations já aplicadas:
 * RUN_AULAS_INTEGRATION=1 AULAS_MYSQL_PORT=<porta> (usuário root, senha
 * `aulas-fixture-only`, banco `aulas_fixture`). Nunca carrega .env.
 */
export const integracao =
  process.env.RUN_AULAS_INTEGRATION === '1' ? describe : describe.skip;

export interface Construtor {
  source: DataSource;
  catalogo: AdminAulasService;
  publicacao: AdminAulasPublicacaoService;
  modulos: AdminModulosService;
  bncc: BnccService;
  /** Só o console: a leitura pela turma tem os próprios testes de escopo. */
  planos: PlanoAulaService;
  noS3: (chave: string) => void;
  admin: Usuario;
  modulo: Modulo;
  criar: (posicao?: number) => ReturnType<AdminAulasService['criarAula']>;
  documentoValido: (aulaId: number) => AulaDocumento;
}

/** Registra os hooks do Jest e devolve o contexto preenchido a cada teste. */
export function construtorFixture(): Construtor {
  const ctx = {} as Construtor;
  const arquivosNoS3 = new Set<string>();
  const s3 = {
    headObject: (chave: string) =>
      Promise.resolve(
        arquivosNoS3.has(chave)
          ? {
              contentLength: 10,
              contentType: chave.endsWith('.mp4') ? 'video/mp4' : 'image/webp',
            }
          : null,
      ),
    generatePresignedGetUrl: (chave: string) =>
      Promise.resolve(`https://s3.test/${chave}`),
    generatePresignedUploadPost: (chave: string) =>
      Promise.resolve({
        url: 'https://s3.test/upload',
        fields: { key: chave },
      }),
  };

  beforeAll(async () => {
    const port = Number(process.env.AULAS_MYSQL_PORT);
    const source = await new DataSource({
      type: 'mysql',
      host: '127.0.0.1',
      port,
      username: 'root',
      password: 'aulas-fixture-only',
      database: 'aulas_fixture',
      entities: [
        Empresa,
        Usuario,
        AdminAuditEvent,
        Modulo,
        Aula,
        AulaQuiz,
        UsuarioAula,
        AulaVersao,
        TurmaModulo,
        BnccHabilidade,
        AulaBncc,
        PlanoAulaVersao,
      ],
      timezone: '-03:00',
      synchronize: false,
      logging: false,
    }).initialize();
    const auditoria = new AuditoriaAulas(new AdminAuditService(source));
    ctx.source = source;
    ctx.catalogo = new AdminAulasService(source, s3 as never, auditoria);
    ctx.modulos = new AdminModulosService(source, s3 as never, auditoria);
    ctx.publicacao = new AdminAulasPublicacaoService(
      source,
      s3 as never,
      auditoria,
    );
    ctx.bncc = new BnccService(source, auditoria);
    ctx.planos = new PlanoAulaService(source, s3 as never, auditoria);
    const empresa = await source
      .getRepository(Empresa)
      .save({ nome: `Plataforma ${Date.now()}` });
    ctx.admin = await source.getRepository(Usuario).save({
      name: 'Admin Fixture',
      password: 'fixture-unused',
      role: Role.PLATFORM_ADMIN,
      empresa_id: empresa.id,
    } as Partial<Usuario>);
  }, 60_000);

  afterAll(() => ctx.source?.destroy());

  beforeEach(async () => {
    const modulo = await ctx.source.getRepository(Modulo).save({
      title: 'Módulo construtor',
      description: 'Fixture',
      category: 'fixture',
    } as Partial<Modulo>);
    ctx.modulo = modulo;
    await ctx.source.getRepository(Aula).save({
      modulo_id: modulo.id,
      title: 'Aula antiga',
      type: AulaType.TEXTO,
      order: 1,
      pages: ['Entenda o tema\n\nTexto.'],
    });
  });

  ctx.noS3 = (chave: string) => arquivosNoS3.add(chave);

  ctx.criar = (posicao?: number) =>
    ctx.catalogo.criarAula(ctx.admin.id, {
      modulo_id: ctx.modulo.id,
      title: 'Links disfarçados',
      type: AulaType.TEXTO,
      xp: 50,
      posicao,
    });

  ctx.documentoValido = (aulaId: number): AulaDocumento => {
    const chave = `modulos/${ctx.modulo.id}/aulas/${aulaId}/midia/0123456789abcdef01234567.mp4`;
    arquivosNoS3.add(chave);
    return {
      schema: 1,
      etapas: [
        {
          id: 'entenda',
          papel: 'entenda',
          rotulo: 'Entenda',
          titulo: 'Entenda o tema',
          blocos: [
            { id: 't1', tipo: 'texto', texto: 'Olhe o **endereço** antes.' },
            {
              id: 'v1',
              tipo: 'video',
              arquivo: chave,
              duracao_s: 40,
              obrigatorio: true,
              legenda: '',
            },
          ],
        },
      ],
      quiz: [
        {
          id: 'q1',
          pergunta: 'O que olhar?',
          alternativas: ['Cor', 'Endereço'],
          correta: 1,
          explicacao: 'O endereço revela o site.',
        },
      ],
    };
  };
  return ctx;
}
