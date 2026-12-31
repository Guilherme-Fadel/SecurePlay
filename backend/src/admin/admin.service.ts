import {
  BadRequestException,
  Injectable,
  Inject,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { DataSource, In, Repository } from 'typeorm';

import { Empresa } from '../empresa/empresa.entity';
import { UpdateTemaDto } from './dto/update-tema.dto';
import { S3Service } from '../conteudo/s3/s3.service';
import {
  extensionForLogo,
  isCompanyLogoKey,
  MAX_UPLOAD_BYTES,
} from '../conteudo/s3/upload-policy';
import { Usuario } from '../usuario/usuario.entity';
import { createRegisteredCompany } from './company-registration-create';
import { resolveCompanyParameters } from '../config/features';
import { EmpresaParametrosAudit } from '../empresa/empresa-parametros-audit.entity';
import { UpdateCompanySettingsDto } from './dto/update-company-settings.dto';
import { UpdateCompanyParametersDto } from './dto/update-company-parameters.dto';
import { ensurePendingRankingSeasonsClosed } from '../dashboard/ranking-history';
import { updateRegisteredCompany } from './company-settings-update';
import { CompanyRegistrationDto } from './dto/company-registration.dto';
import {
  ordenarPelaGrid,
  type PedidoDeOrdenacao,
} from '../common/utils/ordenacao-grid';
import { paginaETamanho } from '../common/utils/paginacao';

@Injectable()
export class AdminService {
  constructor(
    @Inject('EMPRESA_REPOSITORY')
    private empresaRepository: Repository<Empresa>,
    @Inject('USUARIO_REPOSITORY')
    private usuarioRepository: Repository<Usuario>,
    @Inject('DATA_SOURCE')
    private readonly dataSource: DataSource,
    private readonly s3Service: S3Service,
  ) {}

  async getTema(userId: number) {
    const empresa = await this.getEmpresaDoUsuario(userId);
    return this.toTema(empresa);
  }

  async updateTema(userId: number, dto: UpdateTemaDto) {
    const empresa = await this.getEmpresaDoUsuario(userId);
    return this.updateTemaDaEmpresa(empresa.id, dto);
  }

  async presignLogo(userId: number, contentType: string) {
    const empresa = await this.getEmpresaDoUsuario(userId);
    return this.presignLogoDaEmpresa(empresa.id, contentType);
  }

  async listarEmpresas() {
    const empresas = await this.empresaRepository.find({
      order: { nome: 'ASC' },
    });
    return empresas.map((empresa) => ({
      id: empresa.id,
      nome: empresa.nome,
      logo_url: empresa.logo_url,
      paleta: empresa.paleta,
    }));
  }

  async listarEmpresasPaginadas(filtros: {
    page?: number;
    pageSize?: number;
    search?: string;
    sort?: 'asc' | 'desc';
    ordenar?: string;
    direcao?: string;
  }) {
    const { page, pageSize } = paginaETamanho(filtros);
    const search =
      typeof filtros.search === 'string'
        ? filtros.search.trim().slice(0, 100)
        : '';
    const direction = filtros.sort === 'desc' ? 'DESC' : 'ASC';
    const query = this.empresaRepository
      .createQueryBuilder('empresa')
      .select([
        'empresa.id',
        'empresa.nome',
        'empresa.logo_url',
        'empresa.paleta',
      ]);
    if (search) {
      query.where('INSTR(LOWER(empresa.nome), LOWER(:search)) > 0', { search });
    }
    ordenarPelaGrid(
      query,
      filtros,
      { company: 'empresa.nome', id: 'empresa.id' },
      'empresa.id',
      [
        ['empresa.nome', direction],
        ['empresa.id', 'ASC'],
      ],
    );
    const [empresas, total] = await query
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    return {
      items: empresas.map((empresa) => ({
        id: empresa.id,
        nome: empresa.nome,
        logo_url: empresa.logo_url,
        paleta: empresa.paleta,
      })),
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async criarEmpresa(
    nome: string,
    emailAdministrador: string,
    criadoPorId: number,
    cadastro: CompanyRegistrationDto,
  ) {
    return createRegisteredCompany(this.dataSource, {
      nome,
      emailAdministrador,
      criadoPorId,
      cadastro,
    });
  }

  async listarUsuariosGlobais() {
    const usuarios = await this.usuarioRepository.find({
      relations: ['empresa'],
      order: { name: 'ASC' },
    });
    return usuarios.map((usuario) => ({
      id: usuario.id,
      name: usuario.name,
      email: usuario.email,
      role: usuario.role,
      level: usuario.level,
      active: usuario.active,
      empresa_id: usuario.empresa_id ?? null,
      empresa_nome: usuario.empresa?.nome ?? null,
    }));
  }

  async listarAuditoriaDaEmpresa(
    empresaId: number,
    filtros: { page?: number; pageSize?: number } & PedidoDeOrdenacao,
  ) {
    const { page, pageSize } = paginaETamanho(filtros);
    const consulta = this.dataSource
      .getRepository(EmpresaParametrosAudit)
      .createQueryBuilder('audit')
      .leftJoin(Usuario, 'autor', 'autor.id = audit.alterado_por_id')
      .where('audit.empresa_id = :empresaId', { empresaId });
    ordenarPelaGrid(
      consulta,
      filtros,
      { date: 'audit.created_at', actor: 'autor.name' },
      'audit.id',
      [
        ['audit.created_at', 'DESC'],
        ['audit.id', 'DESC'],
      ],
    );
    // offset/limit: a junção com o autor (um para um) não repete linhas.
    const [registros, total] = await consulta
      .offset((page - 1) * pageSize)
      .limit(pageSize)
      .getManyAndCount();
    const autoresIds = [
      ...new Set(registros.map((registro) => registro.alterado_por_id)),
    ];
    const autores = autoresIds.length
      ? await this.usuarioRepository.find({ where: { id: In(autoresIds) } })
      : [];
    const autoresPorId = new Map(autores.map((autor) => [autor.id, autor]));

    return {
      items: registros.map((registro) => ({
        id: registro.id,
        created_at: registro.created_at,
        alterado_por: (() => {
          const autor = autoresPorId.get(registro.alterado_por_id);
          return autor
            ? { id: autor.id, name: autor.name, email: autor.email }
            : null;
        })(),
        configuracoes_alteradas: Object.keys(registro.atual).filter(
          (key) =>
            JSON.stringify(
              registro.atual[key as keyof typeof registro.atual],
            ) !==
            JSON.stringify(
              registro.anterior[key as keyof typeof registro.anterior],
            ),
        ).length,
      })),
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async getTemaDaEmpresa(empresaId: number) {
    return this.toTema(await this.getEmpresa(empresaId));
  }

  async getParametros(userId: number) {
    const empresa = await this.getEmpresaDoUsuario(userId);
    return resolveCompanyParameters(empresa.parametros_funcionalidades);
  }

  async getParametrosDaEmpresa(empresaId: number) {
    const empresa = await this.getEmpresa(empresaId);
    return resolveCompanyParameters(empresa.parametros_funcionalidades);
  }

  async updateParametrosDaEmpresa(
    empresaId: number,
    userId: number,
    dto: UpdateCompanyParametersDto,
  ) {
    await ensurePendingRankingSeasonsClosed(this.dataSource);
    return this.dataSource.transaction(async (manager) => {
      const empresa = await manager.findOne(Empresa, {
        where: { id: empresaId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!empresa) throw new NotFoundException('Empresa não encontrada');
      const anterior = resolveCompanyParameters(
        empresa.parametros_funcionalidades,
      );
      const atual = resolveCompanyParameters(dto);
      empresa.parametros_funcionalidades = atual;
      await manager.save(Empresa, empresa);
      await manager.save(EmpresaParametrosAudit, {
        empresa_id: empresaId,
        alterado_por_id: userId,
        anterior,
        atual,
      });
      return atual;
    });
  }

  async updateTemaDaEmpresa(empresaId: number, dto: UpdateTemaDto) {
    const empresa = await this.getEmpresa(empresaId);
    if (dto.paleta) empresa.paleta = dto.paleta;
    if (dto.logo_url !== undefined) {
      this.assertLogoBelongsToEmpresa(empresa, dto.logo_url);
      empresa.logo_url = dto.logo_url;
    }
    await this.empresaRepository.save(empresa);
    return this.toTema(empresa);
  }

  async updateConfiguracoesDaEmpresa(
    empresaId: number,
    userId: number,
    dto: UpdateCompanySettingsDto,
  ) {
    await ensurePendingRankingSeasonsClosed(this.dataSource);
    const empresa = await updateRegisteredCompany(this.dataSource, {
      empresaId,
      userId,
      dto,
      validateLogo: (company, key) =>
        this.assertLogoBelongsToEmpresa(company, key),
    });
    return {
      tema: await this.toTema(empresa.target),
      parametros: resolveCompanyParameters(
        empresa.target.parametros_funcionalidades,
      ),
      cadastro: empresa.cadastro,
    };
  }

  async presignLogoDaEmpresa(empresaId: number, contentType: string) {
    const empresa = await this.getEmpresa(empresaId);
    const key = `empresas/${empresa.id}/logo-${randomBytes(12).toString('hex')}.${extensionForLogo(contentType)}`;
    const { url: uploadUrl, fields } =
      await this.s3Service.generatePresignedUploadPost(
        key,
        contentType,
        MAX_UPLOAD_BYTES.logo,
      );

    return { uploadUrl, fields, key };
  }

  private async getEmpresaDoUsuario(userId: number): Promise<Empresa> {
    const usuario = await this.usuarioRepository.findOne({
      where: { id: userId },
    });
    if (!usuario?.empresa_id) {
      throw new NotFoundException('Empresa não encontrada para este usuário');
    }
    return this.getEmpresa(usuario.empresa_id);
  }

  private async getEmpresa(empresaId: number): Promise<Empresa> {
    const empresa = await this.empresaRepository.findOne({
      where: { id: empresaId },
    });
    if (!empresa) throw new NotFoundException('Empresa não encontrada');
    return empresa;
  }

  private assertLogoBelongsToEmpresa(empresa: Empresa, logoUrl: string | null) {
    if (
      logoUrl !== null &&
      logoUrl !== empresa.logo_url &&
      !isCompanyLogoKey(empresa.id, logoUrl)
    ) {
      throw new BadRequestException('Logo não pertence à empresa');
    }
  }

  private async toTema(empresa: Empresa) {
    return {
      nome: empresa.nome,
      logo_url: empresa.logo_url,
      logo_preview_url: empresa.logo_url
        ? await this.s3Service.resolveCompanyLogoUrl(
            empresa.id,
            empresa.logo_url,
          )
        : null,
      paleta: empresa.paleta,
    };
  }
}
