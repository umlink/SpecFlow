import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  SerializeOptions,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { NotificationReadsService } from './notification-reads.service.js';
import {
  notificationListSchema,
  notificationPreferencesSchema,
  notificationQuerySchema,
  unreadCountSchema,
} from './dto/notification-reads.dto.js';

@ApiTags('notifications')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId')
export class NotificationsController {
  constructor(private readonly notifications: NotificationReadsService) {}
  @Get('notifications')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'listNotifications' })
  @ApiResponse({ status: 200, standardSchema: notificationListSchema })
  @SerializeOptions({ schema: notificationListSchema })
  list(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Query({ schema: notificationQuerySchema }) query: z.infer<typeof notificationQuerySchema>,
  ) {
    return this.notifications.list(actor, tenantId, query);
  }
  @Get('notifications/unread-count')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'getNotificationUnreadCount' })
  @ApiResponse({ status: 200, standardSchema: unreadCountSchema })
  @SerializeOptions({ schema: unreadCountSchema })
  count(@CurrentActor() actor: Actor, @Param('tenantId', new ParseUUIDPipe()) tenantId: string) {
    return this.notifications.unreadCount(actor, tenantId);
  }
  @Post('notifications/read-all')
  @HttpCode(204)
  @ApiOperation({ operationId: 'markAllNotificationsRead' })
  @ApiResponse({ status: 204 })
  readAll(@CurrentActor() actor: Actor, @Param('tenantId', new ParseUUIDPipe()) tenantId: string) {
    return this.notifications.read(actor, tenantId);
  }
  @Post('notifications/:id/read')
  @HttpCode(204)
  @ApiOperation({ operationId: 'markNotificationRead' })
  @ApiResponse({ status: 204 })
  read(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.notifications.read(actor, tenantId, id);
  }
  @Get('notification-preferences')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'getNotificationPreferences' })
  @ApiResponse({ status: 200, standardSchema: notificationPreferencesSchema })
  @SerializeOptions({ schema: notificationPreferencesSchema })
  preferences(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
  ) {
    return this.notifications.preferences(actor, tenantId);
  }
  @Put('notification-preferences')
  @ApiOperation({ operationId: 'setNotificationPreferences' })
  @ApiResponse({ status: 200, standardSchema: notificationPreferencesSchema })
  @SerializeOptions({ schema: notificationPreferencesSchema })
  set(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe()) tenantId: string,
    @Body({ schema: notificationPreferencesSchema })
    input: z.infer<typeof notificationPreferencesSchema>,
  ) {
    return this.notifications.setPreferences(actor, tenantId, input);
  }
}
