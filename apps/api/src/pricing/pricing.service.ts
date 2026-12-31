import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { VEHICLE_CATEGORY_TYPICAL_MAX_KG, estimatePrice, pricingConfigSchema, type PriceEstimate, type PriceInput, type PricingConfig } from '@alocamio/shared';
import { Prisma, type CargoItem, type MovingDetails, type PricingCalculation, type PricingRuleSet, type TransportRequest } from '../generated/prisma/client';
import type { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

type Db = Prisma.TransactionClient | PrismaService;

export interface EstimateView {
  available: boolean;
  reason?: string | null;
  suggestedCentimes?: number | null;
  minCentimes?: number | null;
  maxCentimes?: number | null;
  currency: 'MAD';
  factors?: unknown;
  pricingVersion?: number | null;
  isEstimate: true;
  computedAt?: Date;
}

export function priceInput(r: TransportRequest & { items: CargoItem[]; moving: MovingDetails | null }, distanceKm: number | null): PriceInput {
  const m = r.moving;
  const stairs = !!m && ((!!m.pickupFloor && !m.pickupElevator) || (!!m.dropoffFloor && !m.dropoffElevator));
  return {
    movingM3: m?.volumeM3 ?? null,
    movingExtras: !!m && (m.helpers > 0 || m.packing || m.dismantling || stairs),
    distanceKm,
    preferredVehicleCategory: r.preferredVehicleCategory,
    serviceType: r.serviceType,
    totalWeightKg: r.totalWeightKg,
    items: r.items.map((i) => ({ category: i.category, fragile: i.fragile, requiresRefrigeration: i.requiresRefrigeration, specialHandling: i.specialHandling, quantity: i.quantity, lengthCm: i.lengthCm, widthCm: i.widthCm, heightCm: i.heightCm })),
    needsLoading: r.needsLoading,
    needsUnloading: r.needsUnloading,
    loadingBy: r.loadingBy,
    pickupDate: r.pickupDate ? r.pickupDate.toISOString().slice(0, 10) : null,
  };
}

const toView = (e: PriceEstimate, version: number | null): EstimateView =>
  e.available
    ? { ...e, pricingVersion: version }
    : { available: false, reason: e.reason, currency: 'MAD', isEstimate: true, pricingVersion: version };

export const calculationView = (c: PricingCalculation): EstimateView => ({
  available: c.available,
  reason: c.reason,
  suggestedCentimes: c.suggestedCentimes,
  minCentimes: c.minCentimes,
  maxCentimes: c.maxCentimes,
  currency: 'MAD',
  factors: c.factors,
  pricingVersion: c.pricingVersion,
  isEstimate: true,
  computedAt: c.createdAt,
});

/** Reference prices from admin rules (spec §7). The carrier stays free to offer any price; the customer chooses. */
@Injectable()
export class PricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async active(db: Db = this.prisma): Promise<{ set: PricingRuleSet; config: PricingConfig } | null> {
    const set = await db.pricingRuleSet.findFirst({ where: { active: true } });
    if (!set) return null;
    // Stored configs were validated on creation; re-parse defensively so a bad row can never price anything.
    const parsed = pricingConfigSchema.safeParse(set.config);
    return parsed.success ? { set, config: parsed.data } : null;
  }

  async estimate(input: PriceInput, db: Db = this.prisma): Promise<EstimateView> {
    const rules = await this.active(db);
    return toView(estimatePrice(rules?.config ?? null, input, VEHICLE_CATEGORY_TYPICAL_MAX_KG), rules?.set.version ?? null);
  }

  /** Computes and stores the reference price for a request (at publish), so offers can be compared with what was shown. */
  async record(tx: Prisma.TransactionClient, requestId: string, input: PriceInput): Promise<PricingCalculation> {
    const rules = await this.active(tx);
    const e = estimatePrice(rules?.config ?? null, input, VEHICLE_CATEGORY_TYPICAL_MAX_KG);
    return tx.pricingCalculation.create({
      data: {
        requestId,
        ruleSetId: rules?.set.id ?? null,
        pricingVersion: e.available ? rules!.set.version : null,
        available: e.available,
        reason: e.available ? null : e.reason,
        suggestedCentimes: e.available ? e.suggestedCentimes : null,
        minCentimes: e.available ? e.minCentimes : null,
        maxCentimes: e.available ? e.maxCentimes : null,
        factors: e.available ? (e.factors as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
        inputs: input as unknown as Prisma.InputJsonValue,
      },
    });
  }

  async latest(requestId: string): Promise<EstimateView | null> {
    const c = await this.prisma.pricingCalculation.findFirst({ where: { requestId }, orderBy: { createdAt: 'desc' } });
    return c ? calculationView(c) : null;
  }

  // ---------------------------------------------------------------------------
  // Admin: rule sets are append-only versions; activating one deactivates the previous one.
  // ---------------------------------------------------------------------------

  list() {
    return this.prisma.pricingRuleSet.findMany({ orderBy: { version: 'desc' } });
  }

  async create(admin: AuthUser, ip: string | null, config: PricingConfig, notes?: string) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const last = await tx.pricingRuleSet.aggregate({ _max: { version: true } });
          const set = await tx.pricingRuleSet.create({
            data: { version: (last._max.version ?? 0) + 1, config: config as unknown as Prisma.InputJsonValue, notes: notes ?? null, createdById: admin.id },
          });
          await this.audit.log({ action: 'admin.pricing.created', actorId: admin.id, entityType: 'pricing_rule_set', entityId: set.id, metadata: { version: set.version }, ip }, tx);
          return set;
        });
      } catch (e) {
        // Two admins saving at once: retry with the next version number.
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
      }
    }
    throw new ConflictException('pricing_version_conflict');
  }

  async activate(admin: AuthUser, ip: string | null, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const set = await tx.pricingRuleSet.findUnique({ where: { id } });
      if (!set) throw new NotFoundException('pricing_rules_not_found');
      if (!pricingConfigSchema.safeParse(set.config).success) throw new ConflictException('pricing_rules_invalid');
      await tx.pricingRuleSet.updateMany({ where: { active: true }, data: { active: false } });
      const updated = await tx.pricingRuleSet.update({ where: { id }, data: { active: true, activatedAt: new Date() } });
      await this.audit.log({ action: 'admin.pricing.activated', actorId: admin.id, entityType: 'pricing_rule_set', entityId: id, metadata: { version: set.version }, ip }, tx);
      return updated;
    });
  }

  async deactivateAll(admin: AuthUser, ip: string | null) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.pricingRuleSet.updateMany({ where: { active: true }, data: { active: false } });
      await this.audit.log({ action: 'admin.pricing.deactivated', actorId: admin.id, entityType: 'pricing_rule_set', metadata: { count }, ip }, tx);
    });
  }
}
