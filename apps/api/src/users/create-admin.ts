import { normalizeMoroccanPhone, PASSWORD_MIN } from '@alocamio/shared';
import type { PrismaService } from '../prisma/prisma.service';
import type { PasswordService } from '../auth/password.service';
import type { AuditService } from '../audit/audit.service';

export interface CreateAdminInput {
  fullName: string;
  email?: string;
  phone?: string;
  password: string;
}

/**
 * Creates an ADMIN account, or grants ADMIN to an existing account with the same phone/email.
 * Admins are never created through the public API.
 */
export async function createAdmin(
  deps: { prisma: PrismaService; passwords: PasswordService; audit: AuditService },
  input: CreateAdminInput,
): Promise<{ id: string; created: boolean }> {
  const email = input.email?.trim().toLowerCase() || undefined;
  const phone = input.phone ? normalizeMoroccanPhone(input.phone) ?? undefined : undefined;
  if (input.phone && !phone) throw new Error('Invalid Moroccan phone number');
  if (!email && !phone) throw new Error('An email or a phone is required');
  if (input.password.length < Math.max(PASSWORD_MIN, 14)) throw new Error('Admin passwords must be at least 14 characters');

  const { prisma, passwords, audit } = deps;
  const existing = await prisma.user.findFirst({ where: { OR: [...(email ? [{ email }] : []), ...(phone ? [{ phone }] : [])] } });
  const passwordHash = existing ? null : await passwords.hash(input.password);

  return prisma.$transaction(async (tx) => {
    const user =
      existing ??
      (await tx.user.create({
        data: { fullName: input.fullName.trim(), email: email ?? null, phone: phone ?? null, passwordHash: passwordHash! },
      }));
    await tx.userRole.createMany({ data: [{ userId: user.id, role: 'ADMIN' }], skipDuplicates: true });
    await audit.log({ action: 'admin.created', actorId: null, entityType: 'user', entityId: user.id, metadata: { via: 'cli', existing: !!existing } }, tx);
    return { id: user.id, created: !existing };
  });
}
