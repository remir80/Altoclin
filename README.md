# ConectaClin — Plataforma SaaS para Clínicas Multiprofissionais (Etapa 1 de 3)

Fundação completa, funcional, modular e expansível para gestão de clínicas multiprofissionais (Psicologia, Medicina/Psiquiatria, Nutrição, Fisioterapia, Fonoaudiologia, Terapia Ocupacional e especialidades cadastráveis).

## Arquitetura de Dados e Armazenamento

- **Banco de Dados Principal:** PostgreSQL (Supabase) configurado via `DATABASE_URL` (`DATABASE_DRIVER="postgresql"` por padrão, sem exigir `SQLITE_DB_PATH`).
- **Schema Relacional:** Definido em `prisma/schema.prisma` e inicializado de forma idempotente pelo adaptador `apps/api/src/db/database.ts`.
- **Armazenamento Privado de Arquivos:** Interface `PrivateFileStorage` (`apps/api/src/lib/storage.ts`) com `SupabaseStorageAdapter` como padrão (`STORAGE_DRIVER="supabase"`), criptografando arquivos com AES-256-GCM antes do upload para o bucket privado do Supabase Storage.
- **Armazenamento S3:** Adaptador `S3StorageAdapter` validado apenas quando `STORAGE_DRIVER="s3"`.

## Configuração Mínima Necessária

Copie `.env.example` para `.env` e informe apenas as variáveis obrigatórias:

- `DATABASE_URL`: string de conexão PostgreSQL do Supabase.
- `AUTH_SECRET`: segredo aleatório (mínimo 32 caracteres).
- `CSRF_SECRET`: segredo aleatório distinto de `AUTH_SECRET` (mínimo 32 caracteres).
- `SUPABASE_URL`: URL do projeto Supabase (`https://<id>.supabase.co`).
- `SUPABASE_SECRET_KEY`: Secret API Key (`sb_secret_...`) do Supabase (uso exclusivo do backend).
- `SUPABASE_STORAGE_BUCKET`: opcional (padrão seguro `conectaclin-private-docs`).

Parâmetros operacionais não sensíveis (`SESSION_TTL_HOURS=12`, `EXTRAORDINARY_TOKEN_TTL_MINUTES=15`, `EMAIL_VERIFICATION_TTL_HOURS=24`, `PASSWORD_RESET_TTL_MINUTES=30`, política de bloqueio e rate limit) já possuem valores padrão seguros.

## Como Executar

```bash
npm install
cp .env.example .env
npm run dev
```

## Como Executar os Testes

```bash
npm test
```

## Integrações Externas Pendentes (Etapas Futuras / Produção)
- Provisionamento e criação do bucket privado no Supabase Storage (`conectaclin-private-docs`).
- Envio real de e-mails transacionais (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`).
- Gateway de pagamentos (Pagar.me / Asaas / Stripe) e emissão de NFS-e municipal.
- Consulta automatizada em conselhos profissionais (etapa atual utiliza conferência manual auditada pelo gestor).
- Módulos clínicos com IA / voz da Etapa 2 (`GEMINI_API_KEY`).
