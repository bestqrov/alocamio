/**
 * Usage (from apps/api, development):
 *   ADMIN_PASSWORD='…' npm run admin:create -- --name "Admin" --email admin@example.ma
 *   ADMIN_PASSWORD='…' npm run admin:create -- --name "Admin" --phone 0612345678
 * Production image (e.g. Coolify terminal of the API container):
 *   bash -c 'read -rsp "Password: " ADMIN_PASSWORD; export ADMIN_PASSWORD; node dist/cli/create-admin.js --name "Admin" --phone 0612345678'
 * The password is read from ADMIN_PASSWORD so it never appears in shell history or process lists.
 */
import 'reflect-metadata';
import { parseArgs } from 'node:util';
import { loadEnv } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { PasswordService } from '../auth/password.service';
import { AuditService } from '../audit/audit.service';
import { createAdmin } from '../users/create-admin';

async function main(): Promise<void> {
  try {
    process.loadEnvFile('.env');
  } catch {
    /* use real environment */
  }
  const { values } = parseArgs({ options: { name: { type: 'string' }, email: { type: 'string' }, phone: { type: 'string' } } });
  const password = process.env.ADMIN_PASSWORD;
  if (!values.name || !password) throw new Error('--name and the ADMIN_PASSWORD environment variable are required');

  const prisma = new PrismaService(loadEnv());
  try {
    const result = await createAdmin(
      { prisma, passwords: new PasswordService(), audit: new AuditService(prisma) },
      { fullName: values.name, email: values.email, phone: values.phone, password },
    );
    console.log(result.created ? `Admin created: ${result.id}` : `ADMIN role granted to existing user: ${result.id}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
