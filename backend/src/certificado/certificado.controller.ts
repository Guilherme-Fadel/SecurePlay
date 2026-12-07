import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Request,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../auth/public.decorator';
import { Roles } from '../auth/roles.decorator';
import { papeisCom } from '../auth/permissoes';
import { Role } from '../auth/roles.enum';
import { CertificadoService } from './certificado.service';

type AtorRequest = { user: { userId: number } };

/** Certificados da própria conta: o id do usuário vem da sessão, nunca da URL. */
@Controller('meus-certificados')
export class MeusCertificadosController {
  constructor(private readonly certificados: CertificadoService) {}

  @Get()
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  listar(@Request() req: AtorRequest) {
    return this.certificados.meus(req.user.userId);
  }

  @Get('modulo/:moduloId')
  @Throttle({ short: { limit: 20, ttl: 60000 } })
  doModulo(
    @Request() req: AtorRequest,
    @Param('moduloId', ParseIntPipe) moduloId: number,
  ) {
    return this.certificados.meuDoModulo(req.user.userId, moduloId);
  }

  @Get(':id')
  abrir(@Request() req: AtorRequest, @Param('id', ParseIntPipe) id: number) {
    return this.certificados.meu(req.user.userId, id);
  }
}

/** Gestão: professor da turma, admin da escola e plataforma; escopo no service (404 fora dele). */
@Controller('gestao/certificados')
@Roles(...papeisCom('turma.ver'))
export class CertificadoGestaoController {
  constructor(private readonly certificados: CertificadoService) {}

  @Get('alunos/:usuarioId')
  doAluno(
    @Request() req: AtorRequest,
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
  ) {
    return this.certificados.doAluno(req.user.userId, usuarioId);
  }

  @Get(':id')
  abrir(@Request() req: AtorRequest, @Param('id', ParseIntPipe) id: number) {
    return this.certificados.abrirNaGestao(req.user.userId, id);
  }

  @Post(':id/revogar')
  @Roles(Role.PLATFORM_ADMIN)
  revogar(@Request() req: AtorRequest, @Param('id', ParseIntPipe) id: number) {
    return this.certificados.revogar(req.user.userId, id);
  }
}

/** Verificação pública pelo código: sem login, com limite por IP; só iniciais do aluno. */
@Controller('certificados/verificar')
export class CertificadoPublicoController {
  constructor(private readonly certificados: CertificadoService) {}

  @Public()
  @Get(':codigo')
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  verificar(@Param('codigo') codigo: string) {
    return this.certificados.verificar(codigo);
  }
}
