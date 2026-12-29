import { allowedOrigins, env } from './config/env';
import { apiRateLimiter } from './middlewares/rateLimiter';
import { syncAllProjectsStatus } from './utils/projectStatusSync';
import express, { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { createServer } from 'http';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import dotenv from 'dotenv';
import passport from 'passport';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';
import { configureGoogleAuth } from './config/googleAuth';
import { configureSocket } from './config/socket';
import routes from './routes';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler';
import { prisma } from './config/database';
import { cleanupPersonalProjects } from './scripts/cleanupPersonalProjects';
import { startDeadlineReminderJob } from './jobs/deadlineReminderJob';
import { verifyGeminiOnStartup } from './services/geminiService';

const app = express();
const httpServer = createServer(app);
app.set('etag', false);
app.set('trust proxy', 1);

// Socket.io
export const io = configureSocket(httpServer);
app.set('io', io);

// Google OAuth
configureGoogleAuth();

// Middlewares
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error(`Origin không được phép bởi CORS: ${origin}`));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(morgan('combined'));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(passport.initialize());

// Swagger UI (/api/docs)
const enableApiDocs =
  env.NODE_ENV !== 'production' || process.env.ENABLE_API_DOCS === 'true';
if (enableApiDocs) {
  const openApiPath = path.resolve(__dirname, '../openapi.yaml');
  if (fs.existsSync(openApiPath)) {
    const openApiDoc = YAML.parse(fs.readFileSync(openApiPath, 'utf-8'));
    app.use(
      '/api/docs',
      (_req: Request, res: Response, next: NextFunction) => {
        res.removeHeader('Content-Security-Policy');
        next();
      },
      swaggerUi.serve,
      swaggerUi.setup(openApiDoc, {
        customSiteTitle: 'TaskFlow AI — API Documentation',
      })
    );
  }
}

// Routes
app.use('/api', apiRateLimiter);
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
app.use('/api', routes);
app.get('/', (_req, res) => {
  res.status(200).json({ success: true, message: 'Server active' });
});
app.get('/health', (req, res) => res.json({ status: 'OK', timestamp: new Date().toISOString() }));

// Error handlers
app.use(notFoundHandler);
app.use(errorHandler);

export const startServer = (): void => {
  const PORT = env.PORT;

  httpServer.listen(PORT, async () => {
    console.log(`🚀 Server running on port ${PORT}`);
    try {
      await prisma.$connect();
      console.log('✅ Database connected successfully');
      await cleanupPersonalProjects().catch((err) => console.warn('Lỗi cleanup projects rác:', err));
      await syncAllProjectsStatus().catch((err) => console.warn('Lỗi auto-sync project status:', err));
      startDeadlineReminderJob(io);
      void verifyGeminiOnStartup();
      const address = httpServer.address();
      const port = typeof address === 'object' && address ? address.port : PORT;
      console.log(`Server running at http://localhost:${port}`);
    } catch (error) {
      console.error('❌ Database connection failed:', error);
      process.exit(1);
    }
  });

  process.on('SIGTERM', async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
};

if (require.main === module) startServer();

export default app;
