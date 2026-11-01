import { LabelsModule } from './modules/labels/labels.module.js';
import { TestingModule } from './modules/testing/testing.module.js';
import { DefectsModule } from './modules/defects/defects.module.js';
import { DeveloperAccessModule } from './modules/developer-access/developer-access.module.js';
import { commonErrorCodes } from './common/errors/error-codes.js';
import { AiWeeklyReportsModule } from './modules/ai/ai-weekly-reports.module.js';
import { AiRiskAdviceModule } from './modules/ai/ai-risk-advice.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { ExportsModule } from './modules/exports/exports.module.js';
import { CommentsModule } from './modules/comments/comments.module.js';
import { AiBreakdownModule } from './modules/ai/ai-breakdown.module.js';
import { WorkItemsModule } from './modules/work-items/work-items.module.js';
import { InsightsModule } from './modules/insights/insights.module.js';
import { TasksModule } from './modules/tasks/tasks.module.js';
import { AiModule } from './modules/ai/ai.module.js';
import { RequirementsModule } from './modules/requirements/requirements.module.js';
import { TimesheetsModule } from './modules/timesheets/timesheets.module.js';
import { IterationsModule } from './modules/iterations/iterations.module.js';
import { AttachmentsModule } from './modules/attachments/attachments.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { JobsModule } from './modules/jobs/jobs.module.js';
import { ScheduleModule } from '@nestjs/schedule';
import { WorkspaceModule } from './modules/workspace/workspace.module.js';
import { ProjectsModule } from './modules/projects/projects.module.js';
import { RecoveryModule } from './modules/recovery/recovery.module.js';
import {
  BadRequestException,
  Module,
  StandardSchemaSerializerInterceptor,
  StandardSchemaValidationPipe,
} from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { ProblemFilter } from './common/filters/problem.filter.js';
import { EnvelopeInterceptor } from './common/interceptors/envelope.interceptor.js';
import { CreatedStatusInterceptor } from './common/interceptors/created-status.interceptor.js';
import { validateEnvironment } from './config/environment.js';
import type { Environment } from './config/environment.js';
import { DatabaseModule } from './infrastructure/database/database.module.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { HealthModule } from './modules/health/health.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Environment, true>) => ({
        pinoHttp: {
          level: config.get('LOG_LEVEL', { infer: true }),
          redact: {
            paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
            censor: '[REDACTED]',
          },
          serializers: {
            req: (request: { id: string; method: string; url: string }) => ({
              id: request.id,
              method: request.method,
              url: request.url.split('?')[0],
            }),
          },
        },
      }),
    }),
    DatabaseModule,
    HealthModule,
    IdentityModule,
    WorkspaceModule,
    ScheduleModule.forRoot(),
    JobsModule,
    NotificationsModule,
    AttachmentsModule,
    IterationsModule,
    RequirementsModule,
    TasksModule,
    WorkItemsModule,
    CommentsModule,
    AiModule,
    AiBreakdownModule,
    AiWeeklyReportsModule,
    AiRiskAdviceModule,
    TimesheetsModule,
    InsightsModule,
    AuditModule,
    ExportsModule,
    ProjectsModule,
    RecoveryModule,
    DeveloperAccessModule,
    LabelsModule,
    TestingModule,
    DefectsModule,
  ],
  providers: [
    {
      provide: APP_PIPE,
      useFactory: () =>
        new StandardSchemaValidationPipe({
          exceptionFactory: (issues) =>
            new BadRequestException({
              code: commonErrorCodes.FIELD_VALIDATION,
              errors: issues.map((issue) => ({
                path:
                  issue.path
                    ?.map((part) => String(typeof part === 'object' ? part.key : part))
                    .join('.') ?? '',
                code: 'INVALID_VALUE',
                message: 'Invalid value.',
              })),
            }),
        }),
    },
    // Normalize accidental Nest POST defaults before the response leaves the application.
    { provide: APP_INTERCEPTOR, useClass: CreatedStatusInterceptor },
    // Envelope stays outside serialization: the serializer validates the domain payload first.
    { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor },
    { provide: APP_INTERCEPTOR, useClass: StandardSchemaSerializerInterceptor },
    { provide: APP_FILTER, useClass: ProblemFilter },
  ],
})
export class AppModule {}
