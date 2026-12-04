-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "DriverEarningTransactionType" AS ENUM ('TRIP_EARNING', 'PLATFORM_COMMISSION', 'ADJUSTMENT_CREDIT', 'ADJUSTMENT_DEBIT', 'REFUND_REVERSAL');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "DriverEarningStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REVERSED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "driver_earning_ledger" (
    "id" UUID NOT NULL,
    "driver_id" UUID NOT NULL,
    "booking_id" UUID,
    "trip_id" UUID,
    "payment_id" UUID,
    "transaction_type" "DriverEarningTransactionType" NOT NULL,
    "status" "DriverEarningStatus" NOT NULL DEFAULT 'PENDING',
    "currency" VARCHAR(8) NOT NULL DEFAULT 'ETB',
    "gross_amount_minor" INTEGER NOT NULL,
    "commission_amount_minor" INTEGER NOT NULL DEFAULT 0,
    "net_amount_minor" INTEGER NOT NULL,
    "idempotency_key" VARCHAR(128) NOT NULL,
    "trip_reference" VARCHAR(64),
    "payment_method" VARCHAR(32),
    "description" VARCHAR(255) NOT NULL,
    "metadata" JSONB,
    "effective_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "driver_earning_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "driver_earning_ledger_idempotency_key_key" ON "driver_earning_ledger"("idempotency_key");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "driver_earning_ledger_driver_id_status_effective_at_idx" ON "driver_earning_ledger"("driver_id", "status", "effective_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "driver_earning_ledger_driver_id_transaction_type_effective_at_idx" ON "driver_earning_ledger"("driver_id", "transaction_type", "effective_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "driver_earning_ledger_booking_id_idx" ON "driver_earning_ledger"("booking_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "driver_earning_ledger_trip_id_idx" ON "driver_earning_ledger"("trip_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "driver_earning_ledger_payment_id_idx" ON "driver_earning_ledger"("payment_id");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "driver_earning_ledger" ADD CONSTRAINT "driver_earning_ledger_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "driver_earning_ledger" ADD CONSTRAINT "driver_earning_ledger_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "driver_earning_ledger" ADD CONSTRAINT "driver_earning_ledger_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "driver_earning_ledger" ADD CONSTRAINT "driver_earning_ledger_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
