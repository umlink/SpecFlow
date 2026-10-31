import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { uuidPathSchema } from '../../common/dto/project-params.dto.js';
import { Body, Controller, Get, Header, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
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
const itemParams = z.strictObject({ tenantId: uuidPathSchema, id: uuidPathSchema });

@ApiTags('notifications')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId')
export class NotificationsController {
  constructor(private readonly notifications: NotificationReadsService) {}
  @Get('notifications')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'listNotifications', status: 200, response: notificationListSchema })
  list(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidPathSchema }) tenantId: string,
    @Query({ schema: notificationQuerySchema }) query: z.infer<typeof notificationQuerySchema>,
  ) {
    return this.notifications.list(actor, tenantId, query);
  }
  @Get('notifications/unread-count')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'getNotificationUnreadCount',
    status: 200,
    response: unreadCountSchema,
  })
  count(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidPathSchema }) tenantId: string,
  ) {
    return this.notifications.unreadCount(actor, tenantId);
  }
  @Post('notifications/read-all')
  @ApiEndpoint({ operationId: 'markAllNotificationsRead', status: 204 })
  readAll(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidPathSchema }) tenantId: string,
  ) {
    return this.notifications.read(actor, tenantId);
  }
  @Post('notifications/:id/read')
  @ApiEndpoint({ operationId: 'markNotificationRead', status: 204 })
  read(
    @CurrentActor() actor: Actor,
    @Param({ schema: itemParams }) { tenantId, id }: z.infer<typeof itemParams>,
  ) {
    return this.notifications.read(actor, tenantId, id);
  }
  @Get('notification-preferences')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'getNotificationPreferences',
    status: 200,
    response: notificationPreferencesSchema,
  })
  preferences(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidPathSchema }) tenantId: string,
  ) {
    return this.notifications.preferences(actor, tenantId);
  }
  @Put('notification-preferences')
  @ApiEndpoint({
    operationId: 'setNotificationPreferences',
    status: 200,
    response: notificationPreferencesSchema,
  })
  set(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidPathSchema }) tenantId: string,
    @Body({ schema: notificationPreferencesSchema })
    input: z.infer<typeof notificationPreferencesSchema>,
  ) {
    return this.notifications.setPreferences(actor, tenantId, input);
  }
}
