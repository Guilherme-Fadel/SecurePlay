import { Controller, Get, Param, Query } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { papeisCom } from '../auth/permissoes';
import { PlatformRecordsService } from './platform-records.service';

@Controller('platform/admin/registros')
@Roles(...papeisCom('plataforma.ler'))
export class PlatformRecordsController {
  constructor(private readonly records: PlatformRecordsService) {}

  @Get(':resource')
  list(
    @Param('resource') resource: string,
    @Query()
    query: {
      page?: string;
      pageSize?: string;
      empresaId?: string;
      search?: string;
      status?: string;
      sort?: string;
      ordenar?: string;
      direcao?: string;
    },
  ) {
    return this.records.list(resource, query);
  }
}
