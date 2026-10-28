import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { AccessModule } from '../access/access.module.js';
import { WorkspaceService } from './workspace.service.js';
import { PlatformTenantsController } from './platform-tenants.controller.js';
import { WorkspaceController } from './workspace.controller.js';
import { WorkspaceGlobalController } from './workspace-global.controller.js';
@Module({
  imports: [DatabaseModule, IdentityModule, AccessModule],
  providers: [WorkspaceService],
  controllers: [PlatformTenantsController, WorkspaceController, WorkspaceGlobalController],
  exports: [WorkspaceService],
})
export class WorkspaceModule {}
