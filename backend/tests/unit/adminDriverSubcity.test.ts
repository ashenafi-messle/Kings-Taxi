import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockPrisma, mockAudit, mockEmitAvailability } = vi.hoisted(() => ({
  mockPrisma: {
    driver: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    subcity: {
      findFirst: vi.fn(),
    },
    driverSubcity: {
      deleteMany: vi.fn(),
      create: vi.fn(),
    },
    trip: {
      count: vi.fn(async () => 12),
    },
    $transaction: vi.fn(),
  },
  mockAudit: {
    record: vi.fn(),
  },
  mockEmitAvailability: vi.fn(),
}));

vi.mock('../../src/core/database/prisma', () => ({
  prisma: mockPrisma,
}));

vi.mock('../../src/core/audit/audit.service', () => ({
  auditService: mockAudit,
}));

vi.mock('../../src/modules/realtime/rideSocket', () => ({
  emitAvailabilityChanged: mockEmitAvailability,
}));

vi.mock('../../src/core/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { adminDriverService } from '../../src/modules/drivers/adminDriver.service';

const DRIVER_ID = '11111111-1111-4111-8111-111111111111';
const OLD_SUBCITY_ID = '22222222-2222-4222-8222-222222222222';
const NEW_SUBCITY_ID = '33333333-3333-4333-8333-333333333333';

describe('Super Admin Driver Operating Subcity Reassignment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (cb: any) => cb(mockPrisma));
  });

  it('updates primarySubcityId and DriverSubcity atomically and emits availability sync', async () => {
    mockPrisma.driver.findUnique.mockResolvedValueOnce({
      id: DRIVER_ID,
      fullName: 'Abebe Bikila',
      email: 'abebe@kingstaxi.et',
      phoneNumber: '+251911223344',
      availabilityStatus: 'AVAILABLE',
      primarySubcityId: OLD_SUBCITY_ID,
      deletedAt: null,
      subcities: [{ subcityId: OLD_SUBCITY_ID }],
    });
    mockPrisma.driver.findFirst.mockResolvedValueOnce({
      id: DRIVER_ID,
      fullName: 'Abebe Bikila',
      email: 'abebe@kingstaxi.et',
      phoneNumber: '+251911223344',
      city: 'Gondar',
      accountStatus: 'ACTIVE',
      verificationStatus: 'APPROVED',
      availabilityStatus: 'AVAILABLE',
      rating: 5,
      totalTrips: 12,
      primarySubcity: { id: NEW_SUBCITY_ID, name: 'Azezo', slug: 'azezo', city: 'Gondar' },
      subcities: [
        {
          isPrimary: true,
          subcity: { id: NEW_SUBCITY_ID, name: 'Azezo', slug: 'azezo', city: 'Gondar' },
        },
      ],
      vehicles: [],
      vehicleAssignments: [],
      documents: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    mockPrisma.subcity.findFirst.mockResolvedValue({ id: NEW_SUBCITY_ID, name: 'Azezo' });
    mockPrisma.driver.update.mockResolvedValue({});
    mockPrisma.driverSubcity.deleteMany.mockResolvedValue({ count: 1 });
    mockPrisma.driverSubcity.create.mockResolvedValue({});

    const updated = await adminDriverService.updateDriver(
      DRIVER_ID,
      { subcityId: NEW_SUBCITY_ID },
      'superadmin@kingstaxi.et'
    );

    expect(mockPrisma.driver.update).toHaveBeenCalledWith({
      where: { id: DRIVER_ID },
      data: { primarySubcityId: NEW_SUBCITY_ID },
    });
    expect(mockPrisma.driverSubcity.deleteMany).toHaveBeenCalledWith({ where: { driverId: DRIVER_ID } });
    expect(mockPrisma.driverSubcity.create).toHaveBeenCalledWith({
      data: { driverId: DRIVER_ID, subcityId: NEW_SUBCITY_ID, isPrimary: true },
    });
    expect(mockEmitAvailability).toHaveBeenCalledWith({
      driverId: DRIVER_ID,
      availabilityStatus: 'AVAILABLE',
      subcityIds: [NEW_SUBCITY_ID, OLD_SUBCITY_ID],
    });
    expect(updated.subcityId).toBe(NEW_SUBCITY_ID);
    expect(updated.subcityName).toBe('Azezo');
  });

  it('rejects invalid or inactive subcity IDs and missing drivers', async () => {
    mockPrisma.driver.findUnique.mockResolvedValue({
      id: DRIVER_ID,
      deletedAt: null,
      primarySubcityId: OLD_SUBCITY_ID,
      subcities: [],
    });

    await expect(
      adminDriverService.updateDriver(DRIVER_ID, { subcityId: 'not-a-uuid' }, 'admin@kingstaxi.et')
    ).rejects.toMatchObject({ statusCode: 400 });

    mockPrisma.subcity.findFirst.mockResolvedValue(null);
    await expect(
      adminDriverService.updateDriver(DRIVER_ID, { subcityId: NEW_SUBCITY_ID }, 'admin@kingstaxi.et')
    ).rejects.toMatchObject({ statusCode: 400 });

    mockPrisma.driver.findUnique.mockResolvedValue(null);
    await expect(
      adminDriverService.updateDriver(DRIVER_ID, { subcityId: NEW_SUBCITY_ID }, 'admin@kingstaxi.et')
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
