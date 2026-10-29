import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { Controller, Get, SerializeOptions } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { CurrentActor } from './actor.js';
import type { Actor } from './actor.js';
import { userSummary } from './auth.service.js';
import { userSummarySchema } from './dto/auth.dto.js';

@ApiErrors()
@ApiTags('identity')
@ApiBearerAuth()
@Controller('me')
export class MeController {
  constructor(private readonly db: PrismaService) {}
  @Get()
  @ApiOperation({ operationId: 'getCurrentUser' })
  @ApiResponse({ status: 200, standardSchema: userSummarySchema })
  @SerializeOptions({ schema: userSummarySchema })
  async me(@CurrentActor() actor: Actor) {
    const user = await this.db.users.findUnique({ where: { id: actor.userId } });
    if (!user) throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    return userSummary(user);
  }
}
