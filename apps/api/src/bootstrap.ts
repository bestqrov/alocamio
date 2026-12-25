import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { csrfMiddleware, CSRF_HEADER } from './common/csrf.middleware';
import type { Env } from './config/env';

/** HTTP hardening shared by `main.ts` and the integration tests, so tests run the real stack. */
export function configureApp(app: NestExpressApplication, env: Env): void {
  app.useLogger(app.get(Logger));
  app.set('trust proxy', env.TRUST_PROXY_HOPS);
  app.disable('x-powered-by');
  app.enableCors({
    origin: env.CORS_ORIGINS,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    allowedHeaders: ['content-type', CSRF_HEADER],
  });
  // Swagger UI needs inline scripts; it is off by default in production, where the strict CSP applies.
  app.use(helmet({ contentSecurityPolicy: env.ENABLE_SWAGGER ? false : undefined }));
  app.use(cookieParser());
  app.use(csrfMiddleware);
  app.useBodyParser('json', { limit: '100kb' });
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();

  if (env.ENABLE_SWAGGER) {
    const config = new DocumentBuilder()
      .setTitle('ALO CAMIO API')
      .setVersion('0.1.0')
      .addCookieAuth('ac_at')
      .addApiKey({ type: 'apiKey', in: 'header', name: CSRF_HEADER }, 'csrf')
      .build();
    SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, config));
  }
}
