import { Prisma } from '@prisma/client';
import { prisma } from './prisma';

interface AuditInput {
  hospitalId?: string | null;
  userId?: string | null;
  userEmail?: string | null;
  role?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
}

export async function recordAuditLog(input: AuditInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        hospitalId: input.hospitalId ?? null,
        userId: input.userId ?? null,
        userEmail: input.userEmail ?? null,
        role: input.role ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        details: (input.details ?? undefined) as Prisma.InputJsonValue | undefined,
        ipAddress: input.ipAddress ?? null
      }
    });
  } catch (err) {
    console.error('Audit log write failed:', err);
  }
}
