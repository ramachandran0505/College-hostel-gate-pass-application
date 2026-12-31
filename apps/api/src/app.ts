import { CHGPS_DISPLAY_TIMEZONE } from '@chgps/shared';
import cors from 'cors';
import express, { type Express, type Request, type Response } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { getDatabaseHealth } from './config/database';
import { env } from './config/env';
import { openApiSpec } from './config/openapi';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { requestIdMiddleware } from './middleware/requestId';
import { createAdminRouter } from './routes/admin.routes';
import { createAuthRouter, type AuthRouterOptions } from './routes/auth.routes';
import { createGatePassRouter } from './routes/gatePass.routes';
import { createMeRouter } from './routes/me.routes';
import { createRbacRouter } from './routes/rbac.routes';
import { initializeRealtimeAndNotificationHooks } from './services/notification.service';

export interface CreateAppOptions {
  auth?: AuthRouterOptions;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  initializeRealtimeAndNotificationHooks();

  app.use(requestIdMiddleware);
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN === '*' ? true : env.CORS_ORIGIN.split(',').map((o) => o.trim()),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', async (req: Request, res: Response) => {
    const dbHealth = await getDatabaseHealth();
    const statusCode = dbHealth.connected ? 200 : 503;

    res.status(statusCode).json({
      success: dbHealth.connected,
      data: {
        service: 'chgps-api',
        status: dbHealth.connected ? 'ok' : 'degraded',
        environment: env.NODE_ENV,
        timestampUtc: new Date().toISOString(),
        displayTimezone: CHGPS_DISPLAY_TIMEZONE,
        database: dbHealth,
      },
      meta: {
        requestId: req.requestId ?? 'req_unknown',
      },
    });
  });

  app.get('/api/v1', (req: Request, res: Response) => {
    res.status(200).json({
      success: true,
      data: {
        name: 'CHGPS API',
        version: '0.3.0',
        docsUrl: '/api/docs',
      },
      meta: {
        requestId: req.requestId ?? 'req_unknown',
      },
    });
  });

  app.use('/api/v1/auth', createAuthRouter(options.auth));
  app.use('/api/v1/admin', createAdminRouter());
  app.use('/api/v1/gate-passes', createGatePassRouter());
  app.use('/api/v1/me', createMeRouter());
  app.use('/api/v1/rbac', createRbacRouter());

  if (env.NODE_ENV !== 'production') {
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));
    app.get('/api/docs.json', (_req: Request, res: Response) => {
      res.status(200).json(openApiSpec);
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
