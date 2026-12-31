import { randomUUID } from 'node:crypto';
import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Env } from './config/env';
import { ConfigModule } from './config/config.module';
import { PrismaModule } from './prisma/prisma.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { StorageModule } from './storage/storage.module';
import { CarriersModule } from './carriers/carriers.module';
import { CompaniesModule } from './companies/companies.module';
import { VehiclesModule } from './vehicles/vehicles.module';
import { AccountDocumentsModule } from './account-documents/account-documents.module';
import { RequestsModule } from './requests/requests.module';
import { OffersModule } from './offers/offers.module';
import { MessagesModule } from './messages/messages.module';
import { MatchingModule } from './matching/matching.module';
import { VoiceModule } from './voice/voice.module';
import { NotificationsModule } from './notifications/notifications.module';
import { HealthController } from './health.controller';
import { AUTH_RATE_LIMIT } from './common/decorators';

@Module({})
export class AppModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(env),
        LoggerModule.forRoot({
          pinoHttp: {
            level: env.LOG_LEVEL,
            genReqId: (req: IncomingMessage, res: ServerResponse) => {
              const id = randomUUID();
              res.setHeader('x-request-id', id);
              return id;
            },
            // Never log credentials, tokens or CSRF values.
            redact: {
              paths: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-csrf-token"]', 'res.headers["set-cookie"]'],
              censor: '[redacted]',
            },
            autoLogging: { ignore: (req: IncomingMessage) => req.url === '/api/v1/health' },
            transport: env.NODE_ENV === 'development' ? { target: 'pino-pretty', options: { singleLine: true } } : undefined,
          },
        }),
        ThrottlerModule.forRoot([
          { name: 'default', ttl: 60_000, limit: 120 },
          {
            name: 'auth',
            ttl: 60_000,
            limit: env.AUTH_RATE_LIMIT_PER_MINUTE,
            // Only routes marked @AuthRateLimit() count against the stricter limit.
            skipIf: (ctx) => Reflect.getMetadata(AUTH_RATE_LIMIT, ctx.getHandler()) !== true,
          },
          {
            // Every upload endpoint takes multipart bodies, so this one limit covers documents, media, audio and evidence.
            name: 'upload',
            ttl: 60_000,
            limit: env.UPLOAD_RATE_LIMIT_PER_MINUTE,
            skipIf: (ctx) => !/^multipart\//i.test(String(ctx.switchToHttp().getRequest<IncomingMessage>().headers['content-type'] ?? '')),
          },
        ]),
        PrismaModule,
        AuditModule,
        NotificationsModule,
        AuthModule,
        UsersModule,
        StorageModule,
        CarriersModule,
        CompaniesModule,
        VehiclesModule,
        AccountDocumentsModule,
        RequestsModule,
        OffersModule,
        MessagesModule,
        MatchingModule,
        VoiceModule,
      ],
      controllers: [HealthController],
      // Throttling runs before authentication so floods never reach the database.
      providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
    };
  }
}
