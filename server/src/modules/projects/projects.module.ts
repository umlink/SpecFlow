import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { ProjectWebhookClient } from './project-webhook-client.js';
import { ProjectWebhookService } from './project-webhook.service.js';
import { RequirementWebhookJob } from './requirement-webhook.job.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';
import { ProjectCodingRulesService } from './project-coding-rules.service.js';
@Module({
  imports: [DatabaseModule, AccessModule, JobsModule],
  providers: [
    ProjectsService,
    ProjectCodingRulesService,
    ProjectWebhookClient,
    ProjectWebhookService,
    RequirementWebhookJob,
  ],
  controllers: [ProjectsController],
  exports: [ProjectsService, ProjectCodingRulesService],
})
export class ProjectsModule {}
