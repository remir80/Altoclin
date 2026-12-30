import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { parseServerConfig } from './apps/api/src/config/env.ts';
import { openDatabase } from './apps/api/src/db/database.ts';
import { createApiApp } from './apps/api/src/app.ts';

async function attachFrontend(app: express.Express, isProduction: boolean) {
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // Evita tentativa de conexão WebSocket HMR desativada neste ambiente de preview.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) return next();
        const patched = result.code.replace('await wsTransport.connect(handlers);', 'return;');
        res.type('application/javascript').send(patched);
      } catch {
        next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const indexPath = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(503).send('Frontend build not found.');
      }
    });
  }
}

function isNonRetryableDbError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /tenant\/user .* not found|password authentication failed|does not exist|ENOTFOUND|Invalid/i.test(msg);
}

function summarizeDbError(err: unknown, driver: string = 'postgresql'): string {
  const raw = err instanceof Error ? err.message : String(err);
  const label = driver === 'mysql' ? 'MySQL' : 'PostgreSQL';
  if (/tenant\/user .* not found/i.test(raw)) {
    return `Não foi possível localizar o projeto/usuário ${label} configurado em DATABASE_URL (verifique se o serviço está ativo ou atualize a string de conexão).`;
  }
  if (/password authentication failed|access denied for user/i.test(raw)) {
    return `Falha de autenticação no ${label} configurado em DATABASE_URL. Verifique usuário e senha da conexão.`;
  }
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|timeout/i.test(raw)) {
    return `Não foi possível conectar ao servidor ${label} configurado em DATABASE_URL.`;
  }
  return `Banco de dados ${label} temporariamente indisponível.`;
}

async function openDatabaseWithRetry(
  options: Parameters<typeof openDatabase>[0],
  maxAttempts = 2
) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await openDatabase(options);
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts && !isNonRetryableDbError(err)) {
        const delayMs = attempt * 1500;
        console.warn(
          `[GestorClin] Tentativa ${attempt}/${maxAttempts} de conexão com o banco falhou. Nova tentativa em ${delayMs}ms...`
        );
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      } else {
        break;
      }
    }
  }
  throw lastError;
}

async function startServer() {
  const validation = parseServerConfig(process.env);
  const isProduction = process.env.NODE_ENV === 'production';
  const listenPort = isProduction ? Number(process.env.PORT || 3000) : 3000;

  if (!validation.ok) {
    console.error('[GestorClin] Configuração obrigatória ausente ou inválida:');
    for (const issue of validation.issues) {
      console.error(`  - ${issue.variable}: ${issue.message}`);
    }

    // Mantém o servidor web acessível retornando 503 na API
    // sem criar credenciais fictícias nem substituir PostgreSQL por armazenamento temporário.
    const app = express();
    app.disable('x-powered-by');
    app.get('/api/v1/health', (_req, res) => {
      res.status(503).json({
        ok: false,
        configured: false,
        databaseDriver: validation.databaseDriver,
        storageDriver: validation.storageDriver,
        missingVariables: validation.missingVariables,
        timestamp: new Date().toISOString(),
      });
    });
    app.use('/api/v1', (_req, res) => {
      res.status(503).json({
        error: `Ambiente aguardando configuração obrigatória: ${validation.missingVariables.join(', ')}.`,
        code: 'ENV_NOT_CONFIGURED',
        missingVariables: validation.missingVariables,
      });
    });

    await attachFrontend(app, isProduction);
    app.listen(listenPort, '0.0.0.0', () => {
      console.log(`GestorClin aguardando configuração de ambiente em http://0.0.0.0:${listenPort}`);
    });
    return;
  }

  const config = validation.config;
  const dbOptions =
    config.databaseDriver === 'postgresql'
      ? ({ driver: 'postgresql', databaseUrl: config.databaseUrl! } as const)
      : config.databaseDriver === 'mysql'
      ? ({ driver: 'mysql', databaseUrl: config.databaseUrl! } as const)
      : ({ driver: 'sqlite', sqlitePath: config.sqliteDbPath! } as const);

  let activeApiApp: express.Express | null = null;
  let activeDb: Awaited<ReturnType<typeof openDatabase>> | null = null;
  let lastDbErrorMessage: string | null = null;

  try {
    activeDb = await openDatabaseWithRetry(dbOptions);
    activeApiApp = await createApiApp({ db: activeDb, config });
  } catch (err) {
    lastDbErrorMessage = summarizeDbError(err, config.databaseDriver);
    console.error('[GestorClin] Falha ao conectar ao banco de dados:', err instanceof Error ? err.message : err);
  }

  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    if (activeApiApp && (req.path === '/api' || req.path.startsWith('/api/'))) {
      return activeApiApp(req, res, next);
    }
    next();
  });

  app.get('/api/v1/health', (_req, res) => {
    res.status(503).json({
      ok: false,
      configured: true,
      databaseConnected: false,
      code: 'DATABASE_UNAVAILABLE',
      databaseDriver: config.databaseDriver,
      storageDriver: config.storageDriver,
      error: lastDbErrorMessage || 'Banco de dados indisponível.',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/v1', (_req, res) => {
    res.status(503).json({
      error: lastDbErrorMessage || 'Banco de dados indisponível.',
      code: 'DATABASE_UNAVAILABLE',
    });
  });

  await attachFrontend(app, isProduction);

  const server = app.listen(listenPort, '0.0.0.0', () => {
    if (activeApiApp) {
      console.log(
        `GestorClin server running on http://0.0.0.0:${listenPort} (db=${config.databaseDriver}, storage=${config.storageDriver})`
      );
    } else {
      console.warn(
        `GestorClin web server running on http://0.0.0.0:${listenPort} (API em modo 503: ${lastDbErrorMessage})`
      );
    }
  });

  // Se o banco externo estiver temporariamente indisponível, tenta reconectar sem derrubar o servidor.
  let reconnectTimer: ReturnType<typeof setInterval> | null = null;
  if (!activeApiApp) {
    let reconnecting = false;
    reconnectTimer = setInterval(async () => {
      if (activeApiApp || reconnecting) return;
      reconnecting = true;
      try {
        const db = await openDatabase(dbOptions);
        const apiApp = await createApiApp({ db, config });
        activeDb = db;
        activeApiApp = apiApp;
        lastDbErrorMessage = null;
        if (reconnectTimer) {
          clearInterval(reconnectTimer);
          reconnectTimer = null;
        }
        console.log(
          `[GestorClin] Conexão com o banco restabelecida (db=${config.databaseDriver}, storage=${config.storageDriver})`
        );
      } catch (err) {
        lastDbErrorMessage = summarizeDbError(err, config.databaseDriver);
      } finally {
        reconnecting = false;
      }
    }, 30_000);
  }

  const shutdown = async () => {
    if (reconnectTimer) {
      clearInterval(reconnectTimer);
      reconnectTimer = null;
    }
    server.close(async () => {
      if (activeDb) {
        await activeDb.close();
      }
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start GestorClin server:', err);
  process.exit(1);
});
