import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator';
import { Role } from '../../auth/roles.enum';
import {
  AmostraPhishingDto,
  ItemDadosDto,
  PerguntaDto,
} from './arcade-conteudo.dto';
import { ArcadeConteudoService } from './arcade-conteudo.service';

const num = (valor?: string) => (valor ? Number(valor) : undefined);

/** Conteúdo dos jogos: só a plataforma cria e edita. */
@Controller('platform/admin/jogos')
@Roles(Role.PLATFORM_ADMIN)
export class ArcadeConteudoController {
  constructor(private readonly service: ArcadeConteudoService) {}

  @Get('desafios')
  desafios() {
    return this.service.desafios();
  }

  @Get('perguntas')
  perguntas(
    @Query('q') q?: string,
    @Query('desafioId') desafioId?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('ordenar') ordenar?: string,
    @Query('direcao') direcao?: string,
  ) {
    return this.service.listarPerguntas(
      q,
      num(desafioId),
      num(page),
      num(pageSize),
      { ordenar, direcao },
    );
  }

  @Post('perguntas')
  criarPergunta(@Body() dto: PerguntaDto) {
    return this.service.salvarPergunta(dto);
  }

  @Put('perguntas/:id')
  editarPergunta(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: PerguntaDto,
  ) {
    return this.service.salvarPergunta(dto, id);
  }

  @Delete('perguntas/:id')
  removerPergunta(@Param('id', ParseIntPipe) id: number) {
    return this.service.removerPergunta(id);
  }

  @Get('phishing')
  amostras(
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('ordenar') ordenar?: string,
    @Query('direcao') direcao?: string,
  ) {
    return this.service.listarAmostras(q, num(page), num(pageSize), {
      ordenar,
      direcao,
    });
  }

  @Post('phishing')
  criarAmostra(@Body() dto: AmostraPhishingDto) {
    return this.service.salvarAmostra(dto);
  }

  @Put('phishing/:id')
  editarAmostra(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AmostraPhishingDto,
  ) {
    return this.service.salvarAmostra(dto, id);
  }

  @Get('dados')
  itens(
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('ordenar') ordenar?: string,
    @Query('direcao') direcao?: string,
  ) {
    return this.service.listarItens(q, num(page), num(pageSize), {
      ordenar,
      direcao,
    });
  }

  @Post('dados')
  criarItem(@Body() dto: ItemDadosDto) {
    return this.service.salvarItem(dto);
  }

  @Put('dados/:id')
  editarItem(@Param('id', ParseIntPipe) id: number, @Body() dto: ItemDadosDto) {
    return this.service.salvarItem(dto, id);
  }
}
