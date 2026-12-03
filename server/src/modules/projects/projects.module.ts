import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';
import { ProjectCodingRulesService } from './project-coding-rules.service.js';
@Module({
  imports: [DatabaseModule, AccessModule],
  providers: [ProjectsService, ProjectCodingRulesService],
  controllers: [ProjectsController],
  exports: [ProjectsService, ProjectCodingRulesService],
})
export class ProjectsModule {}
