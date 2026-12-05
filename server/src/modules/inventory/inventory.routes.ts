import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { InventoryCategory, InventoryTxnType, Prisma, Role } from '@prisma/client';
import { BadRequestError, NotFoundError, sendSuccess } from '../../lib/errors';
import { assertSameHospitalRelations, decimal } from '../../lib/tenantDb';
import { authenticate, requireRoles, requireTenant } from '../../middleware/auth';
import { emitHospitalEvent } from '../../lib/realtime';

const router = Router();

router.use(authenticate, requireTenant);

const supplierSchema = z.object({
  code: z.string().min(2).max(30).trim().toUpperCase(),
  name: z.string().min(2).max(150).trim(),
  contactPerson: z.string().min(2).max(120).trim(),
  phone: z.string().min(6).max(30).trim(),
  email: z.string().email().trim().toLowerCase().optional().or(z.literal('')),
  address: z.string().min(3).max(250).trim(),
  gstin: z.string().max(30).trim().optional()
});

const itemSchema = z.object({
  code: z.string().min(2).max(30).trim().toUpperCase(),
  name: z.string().min(2).max(150).trim(),
  category: z.enum(['SURGICAL', 'CONSUMABLE', 'EQUIPMENT', 'LINEN', 'STATIONERY', 'OTHER']),
  unit: z.string().min(1).max(40).trim(),
  currentStock: z.coerce.number().int().min(0).default(0),
  reorderLevel: z.coerce.number().int().min(0).default(10),
  unitCost: z.coerce.number().min(0),
  supplierId: z.string().uuid().optional().nullable()
});

const txnSchema = z.object({
  itemId: z.string().uuid(),
  type: z.enum(['PURCHASE', 'ISSUE', 'ADJUSTMENT', 'RETURN']),
  quantity: z.coerce.number().int().min(1),
  unitCost: z.coerce.number().min(0).optional(),
  supplierId: z.string().uuid().optional().nullable(),
  departmentId: z.string().uuid().optional().nullable(),
  referenceNo: z.string().max(60).trim().optional(),
  notes: z.string().max(300).trim().optional()
});

router.get('/suppliers', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const q = String(req.query.q || '').trim();
  const where: Prisma.SupplierWhereInput = {};
  if (q) {
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { code: { contains: q, mode: 'insensitive' } },
      { contactPerson: { contains: q, mode: 'insensitive' } }
    ];
  }
  const suppliers = await db.supplier.findMany({ where, orderBy: { name: 'asc' } });
  sendSuccess(res, suppliers);
});

router.post(
  '/suppliers',
  requireRoles(Role.HOSPITAL_ADMIN, Role.INVENTORY_MANAGER),
  async (req: Request, res: Response) => {
    const input = supplierSchema.parse(req.body);
    const created = await req.tenantDb!.supplier.create({
      data: {
        hospitalId: req.auth!.hospitalId!,
        code: input.code,
        name: input.name,
        contactPerson: input.contactPerson,
        phone: input.phone,
        email: input.email || null,
        address: input.address,
        gstin: input.gstin || null
      }
    });
    sendSuccess(res, created, 201);
  }
);

router.patch(
  '/suppliers/:id',
  requireRoles(Role.HOSPITAL_ADMIN, Role.INVENTORY_MANAGER),
  async (req: Request, res: Response) => {
    const input = supplierSchema.partial().extend({ isActive: z.boolean().optional() }).parse(req.body);
    const updated = await req.tenantDb!.supplier.update({
      where: { id: String(req.params.id) },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.contactPerson !== undefined ? { contactPerson: input.contactPerson } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.email !== undefined ? { email: input.email || null } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.gstin !== undefined ? { gstin: input.gstin || null } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {})
      }
    });
    sendSuccess(res, updated);
  }
);

router.get('/items', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const q = String(req.query.q || '').trim();
  const category = String(req.query.category || 'ALL');
  const lowStockOnly = req.query.lowStock === 'true';
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));

  const where: Prisma.InventoryItemWhereInput = {};
  if (category !== 'ALL') where.category = category as InventoryCategory;
  if (q) {
    where.OR = [
      { code: { contains: q, mode: 'insensitive' } },
      { name: { contains: q, mode: 'insensitive' } }
    ];
  }

  const allItems = await db.inventoryItem.findMany({
    where,
    orderBy: { name: 'asc' },
    include: { supplier: { select: { id: true, name: true } } }
  });

  const filtered = lowStockOnly ? allItems.filter((it) => it.currentStock <= it.reorderLevel) : allItems;
  const total = filtered.length;
  const paged = filtered.slice((page - 1) * limit, page * limit);

  sendSuccess(res, paged, 200, {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit))
  });
});

router.post(
  '/items',
  requireRoles(Role.HOSPITAL_ADMIN, Role.INVENTORY_MANAGER),
  async (req: Request, res: Response) => {
    const input = itemSchema.parse(req.body);
    const hospitalId = req.auth!.hospitalId!;
    if (input.supplierId) {
      await assertSameHospitalRelations(hospitalId, [
        { model: 'supplier', id: input.supplierId, label: 'Supplier' }
      ]);
    }
    const created = await req.tenantDb!.inventoryItem.create({
      data: {
        hospitalId,
        code: input.code,
        name: input.name,
        category: input.category as InventoryCategory,
        unit: input.unit,
        currentStock: input.currentStock,
        reorderLevel: input.reorderLevel,
        unitCost: decimal(input.unitCost.toFixed(2)),
        supplierId: input.supplierId || null
      }
    });
    sendSuccess(res, created, 201);
  }
);

router.patch(
  '/items/:id',
  requireRoles(Role.HOSPITAL_ADMIN, Role.INVENTORY_MANAGER),
  async (req: Request, res: Response) => {
    const input = itemSchema.partial().extend({ isActive: z.boolean().optional() }).parse(req.body);
    const updated = await req.tenantDb!.inventoryItem.update({
      where: { id: String(req.params.id) },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.category !== undefined ? { category: input.category as InventoryCategory } : {}),
        ...(input.unit !== undefined ? { unit: input.unit } : {}),
        ...(input.reorderLevel !== undefined ? { reorderLevel: input.reorderLevel } : {}),
        ...(input.unitCost !== undefined ? { unitCost: decimal(input.unitCost.toFixed(2)) } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {})
      }
    });
    sendSuccess(res, updated);
  }
);

router.post(
  '/transactions',
  requireRoles(Role.HOSPITAL_ADMIN, Role.INVENTORY_MANAGER),
  async (req: Request, res: Response) => {
    const input = txnSchema.parse(req.body);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    await assertSameHospitalRelations(hospitalId, [
      { model: 'inventoryItem', id: input.itemId, label: 'Inventory Item' },
      { model: 'supplier', id: input.supplierId, label: 'Supplier' },
      { model: 'department', id: input.departmentId, label: 'Department' }
    ]);

    const result = await db.$transaction(async (tx) => {
      const item = await tx.inventoryItem.findUnique({ where: { id: input.itemId } });
      if (!item) throw new NotFoundError('Inventory item not found');

      let nextStock = item.currentStock;
      if (input.type === 'PURCHASE' || input.type === 'RETURN') {
        nextStock += input.quantity;
      } else if (input.type === 'ISSUE') {
        if (item.currentStock < input.quantity) {
          throw new BadRequestError(
            `Insufficient stock for ${item.name} (available ${item.currentStock}, requested ${input.quantity})`
          );
        }
        nextStock -= input.quantity;
      } else {
        nextStock = input.quantity;
      }

      const unitCost =
        input.unitCost !== undefined ? decimal(input.unitCost.toFixed(2)) : item.unitCost;
      const totalCost = unitCost.mul(input.quantity).toDecimalPlaces(2);

      await tx.inventoryItem.update({
        where: { id: item.id },
        data: {
          currentStock: nextStock,
          ...(input.type === 'PURCHASE' && input.unitCost !== undefined ? { unitCost } : {})
        }
      });

      const txn = await tx.inventoryTransaction.create({
        data: {
          hospitalId,
          itemId: item.id,
          supplierId: input.supplierId || null,
          departmentId: input.departmentId || null,
          type: input.type as InventoryTxnType,
          quantity: input.quantity,
          unitCost,
          totalCost,
          referenceNo: input.referenceNo || null,
          notes: input.notes || null,
          performedById: req.auth!.userId
        },
        include: {
          item: { select: { name: true, code: true, currentStock: true } },
          supplier: { select: { name: true } },
          department: { select: { name: true } }
        }
      });

      return txn;
    });

    emitHospitalEvent(hospitalId, 'dashboard:updated', { source: 'inventory' });
    sendSuccess(res, result, 201);
  }
);

router.get('/ledger', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const type = String(req.query.type || 'ALL');
  const itemId = String(req.query.itemId || '');
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));

  const where: Prisma.InventoryTransactionWhereInput = {};
  if (type !== 'ALL') where.type = type as InventoryTxnType;
  if (itemId) where.itemId = itemId;

  const [total, items] = await Promise.all([
    db.inventoryTransaction.count({ where }),
    db.inventoryTransaction.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        item: { select: { code: true, name: true, unit: true } },
        supplier: { select: { name: true } },
        department: { select: { name: true } },
        performedBy: { select: { fullName: true } }
      }
    })
  ]);

  sendSuccess(res, items, 200, {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit))
  });
});

export default router;
