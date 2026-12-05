import fs from 'fs';
import path from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockPrisma, mockLogger } = vi.hoisted(() => ({
  mockPrisma: {
    $queryRaw: vi.fn(),
    $executeRawUnsafe: vi.fn(),
  },
  mockLogger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('../../src/core/database/prisma', () => ({
  prisma: mockPrisma,
}));

vi.mock('../../src/core/logging/logger', () => ({
  logger: mockLogger,
}));

import { ensureDatabaseSchema } from '../../src/core/database/schemaInitializer';

describe('Driver Earning Ledger Schema & Migration Consistency', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$executeRawUnsafe.mockResolvedValue(0);
  });

  it('executes driver_earning_ledger DDL even when drivers.account_status and vehicles.vin_number already exist', async () => {
    let queryCall = 0;
    mockPrisma.$queryRaw.mockImplementation(() => {
      queryCall += 1;
      if (queryCall === 1) return Promise.resolve([{ '?column?': 1 }]); // SELECT 1
      if (queryCall === 2) return Promise.resolve([{ exists: true }]); // verify driver_earning_ledger exists
      if (queryCall === 3) return Promise.resolve([{ table_name: 'admin_password_resets' }]);
      // checkDriverCols and checkVehicleCols both non-empty -> triggers early return after ledger DDL
      return Promise.resolve([{ column_name: 'existing_col' }]);
    });

    await ensureDatabaseSchema();

    const executedSql = mockPrisma.$executeRawUnsafe.mock.calls.map((c) => String(c[0]));
    expect(executedSql.some((sql) => sql.includes('CREATE TYPE "DriverEarningTransactionType"'))).toBe(true);
    expect(executedSql.some((sql) => sql.includes('CREATE TYPE "DriverEarningStatus"'))).toBe(true);
    expect(executedSql.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS "driver_earning_ledger"'))).toBe(true);
    expect(executedSql.some((sql) => sql.includes('driver_earning_ledger_idempotency_key_key'))).toBe(true);
    expect(mockLogger.info).toHaveBeenCalledWith(
      '[Schema Initializer] Driver Earnings Ledger schema verified (public.driver_earning_ledger exists).'
    );
  });

  it('has a valid Prisma migration matching the DriverEarningLedger model in schema.prisma', () => {
    const backendRoot = path.resolve(__dirname, '../..');
    const migrationPath = path.join(
      backendRoot,
      'prisma',
      'migrations',
      '20261130093000_add_driver_earning_ledger',
      'migration.sql'
    );
    const schemaPath = path.join(backendRoot, 'prisma', 'schema.prisma');

    expect(fs.existsSync(migrationPath)).toBe(true);
    const migrationSql = fs.readFileSync(migrationPath, 'utf8');
    const schemaPrisma = fs.readFileSync(schemaPath, 'utf8');

    expect(schemaPrisma).toContain('model DriverEarningLedger');
    expect(schemaPrisma).toContain('@@map("driver_earning_ledger")');
    expect(migrationSql).toContain('CREATE TABLE IF NOT EXISTS "driver_earning_ledger"');
    expect(migrationSql).toContain('DriverEarningTransactionType');
    expect(migrationSql).toContain('DriverEarningStatus');
    expect(migrationSql).toContain('driver_earning_ledger_idempotency_key_key');
    expect(migrationSql).toContain('driver_earning_ledger_driver_id_fkey');
  });
});
