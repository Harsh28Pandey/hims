import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { env } from './config/env';
import { prisma } from './lib/prisma';
import { AppError, sendSuccess } from './lib/errors';
import { openApiSpec, renderOpenApiDocsHtml } from './docs/openapi';
import authRoutes from './modules/auth/auth.routes';
import superAdminRoutes from './modules/super-admin/superAdmin.routes';
import hospitalRoutes from './modules/hospital/hospital.routes';
import doctorsRoutes from './modules/doctors/doctors.routes';
import patientsRoutes from './modules/patients/patients.routes';
import appointmentsRoutes from './modules/appointments/appointments.routes';
import opdRoutes from './modules/opd/opd.routes';
import ipdRoutes from './modules/ipd/ipd.routes';
import labRoutes from './modules/lab/lab.routes';
import pharmacyRoutes from './modules/pharmacy/pharmacy.routes';
import inventoryRoutes from './modules/inventory/inventory.routes';
import billingRoutes from './modules/billing/billing.routes';
import dashboardRoutes from './modules/dashboard/dashboard.routes';
import reportsRoutes from './modules/reports/reports.routes';
import cronRoutes from './modules/cron/cron.routes';

async function healthHandler(_req: Request, res: Response) {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({
      success: true,
      data: {
        status: 'ok',
        database: 'connected',
        environment: env.NODE_ENV,
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString()
      }
    });
  } catch {
    res.status(503).json({
      success: false,
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database connection unavailable'
      }
    });
  }
}

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:']
        }
      }
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (env.corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new AppError(403, 'CORS_FORBIDDEN', 'Origin not allowed by CORS'));
      },
      credentials: true
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/', (_req: Request, res: Response) => {
    sendSuccess(res, {
      name: 'HIMS - Complete Digital Solution for Modern Hospitals',
      version: '1.0.0',
      health: '/api/v1/health',
      docs: '/api/docs'
    });
  });

  app.get('/api/health', healthHandler);

  app.get('/api/docs/openapi.json', (_req: Request, res: Response) => {
    res.status(200).json(openApiSpec);
  });

  app.get('/api/docs', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(200).send(renderOpenApiDocsHtml());
  });

  app.get('/api/docs/', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(200).send(renderOpenApiDocsHtml());
  });

  const apiV1 = express.Router();

  apiV1.get('/health', healthHandler);
  apiV1.get('/openapi.json', (_req: Request, res: Response) => {
    res.status(200).json(openApiSpec);
  });

  apiV1.get('/meta', (_req: Request, res: Response) => {
    sendSuccess(res, {
      name: 'HIMS - Complete Digital Solution for Modern Hospitals',
      version: '1.0.0',
      demoMode: env.DEMO_MODE
    });
  });

  apiV1.use('/auth', authRoutes);
  apiV1.use('/super-admin', superAdminRoutes);
  apiV1.use('/hospital', hospitalRoutes);
  apiV1.use('/doctors', doctorsRoutes);
  apiV1.use('/patients', patientsRoutes);
  apiV1.use('/appointments', appointmentsRoutes);
  apiV1.use('/opd', opdRoutes);
  apiV1.use('/ipd', ipdRoutes);
  apiV1.use('/lab', labRoutes);
  apiV1.use('/pharmacy', pharmacyRoutes);
  apiV1.use('/inventory', inventoryRoutes);
  apiV1.use('/billing', billingRoutes);
  apiV1.use('/dashboard', dashboardRoutes);
  apiV1.use('/reports', reportsRoutes);
  apiV1.use('/cron', cronRoutes);

  app.use('/api/v1', apiV1);

  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found'
      }
    });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        success: false,
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {})
        }
      });
      return;
    }

    if (err instanceof ZodError) {
      res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request payload',
          details: err.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message
          }))
        }
      });
      return;
    }

    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === 'P2002') {
        res.status(409).json({
          success: false,
          error: {
            code: 'UNIQUE_CONSTRAINT',
            message: 'A record with this unique value already exists'
          }
        });
        return;
      }
      if (err.code === 'P2025') {
        res.status(404).json({
          success: false,
          error: {
            code: 'NOT_FOUND',
            message: 'Record not found'
          }
        });
        return;
      }
    }

    const message =
      env.NODE_ENV === 'production'
        ? 'Internal server error'
        : err instanceof Error
          ? err.message
          : 'Internal server error';

    res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message,
        ...(env.NODE_ENV !== 'production' && err instanceof Error ? { stack: err.stack } : {})
      }
    });
  });

  return app;
}

export const app = createApp();
export default app;
