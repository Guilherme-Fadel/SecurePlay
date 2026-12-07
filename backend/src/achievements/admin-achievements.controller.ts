import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Request,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Roles } from '../auth/roles.decorator';
import { Role } from '../auth/roles.enum';
import { AdminAchievementsService } from './admin-achievements.service';
import {
  AchievementInputDto,
  AchievementListQueryDto,
  AchievementPreviewDto,
} from './dto/achievement-admin.dto';

type AdminRequest = { user: { userId: number } };

/**
 * Editor de conquistas do console. A arte usa o mesmo envio dos colecionáveis
 * (`admin/collectibles/art/upload|confirm`), no formato de selo quadrado.
 */
@Controller('admin/achievements')
@Roles(Role.PLATFORM_ADMIN)
export class AdminAchievementsController {
  constructor(private readonly achievements: AdminAchievementsService) {}

  @Get()
  list(@Query() { page, pageSize, ...rest }: AchievementListQueryDto) {
    return this.achievements.list({
      ...rest,
      page: Number(page),
      pageSize: Number(pageSize),
    });
  }

  @Get('options')
  options() {
    return this.achievements.options();
  }

  /** Contagem agregada de quem atenderia a regra hoje; com cache e limite de tempo. */
  @Post('preview')
  @Throttle({ short: { limit: 30, ttl: 60000 } })
  preview(@Body() body: AchievementPreviewDto) {
    return this.achievements.previewCount(body);
  }

  @Post()
  create(@Request() req: AdminRequest, @Body() body: AchievementInputDto) {
    return this.achievements.create(req.user.userId, body);
  }

  @Patch(':id')
  update(
    @Request() req: AdminRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: AchievementInputDto,
  ) {
    return this.achievements.update(req.user.userId, id, body);
  }

  @Post(':id/publish')
  publish(@Request() req: AdminRequest, @Param('id', ParseIntPipe) id: number) {
    return this.achievements.publish(req.user.userId, id);
  }

  @Post(':id/archive')
  archive(@Request() req: AdminRequest, @Param('id', ParseIntPipe) id: number) {
    return this.achievements.archive(req.user.userId, id);
  }

  @Delete(':id')
  remove(@Request() req: AdminRequest, @Param('id', ParseIntPipe) id: number) {
    return this.achievements.remove(req.user.userId, id);
  }
}
