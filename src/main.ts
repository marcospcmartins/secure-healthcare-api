import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app/app.module.js';
import { configureApp } from './app/configure-app.js';
import { loadEnv } from './config/env.js';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.forRoot(env),
    new FastifyAdapter({
      trustProxy: env.TRUST_PROXY,
      bodyLimit: 1_048_576,
      logger: {
        level: 'info',
        // Never log credentials or health data.
        redact: ['req.headers.authorization', 'req.headers["x-signature"]', 'req.body', 'res.body'],
      },
    }),
    { rawBody: true, bufferLogs: true },
  );
  await configureApp(app, {
    rateLimitMax: env.RATE_LIMIT_MAX,
    rateLimitWindow: env.RATE_LIMIT_WINDOW,
  });
  await app.listen({ port: env.PORT, host: '0.0.0.0' });
}

void bootstrap();
