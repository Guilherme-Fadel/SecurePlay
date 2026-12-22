import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.molule';
import { usuarioProviders } from './usuario.providers';
import { UsuarioService } from './usuario.service';
import { UsuarioController } from './usuario.controller';
import { S3Service } from '../conteudo/s3/s3.service';
import { AcessoUsuarioService } from './acesso-usuario.service';
import { AcessibilidadeController } from './acessibilidade/acessibilidade.controller';
import { AcessibilidadeService } from './acessibilidade/acessibilidade.service';

@Module({
  imports: [DatabaseModule],
  controllers: [UsuarioController, AcessibilidadeController],
  providers: [
    ...usuarioProviders,
    UsuarioService,
    S3Service,
    AcessoUsuarioService,
    AcessibilidadeService,
  ],
  exports: [UsuarioService, AcessoUsuarioService, 'USUARIO_REPOSITORY'],
})
export class UsuarioModule {}
