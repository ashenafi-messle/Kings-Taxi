-- Phase 2: Add start/end GPS coordinates and finalized fare amount to trips
ALTER TABLE "trips"
  ADD COLUMN IF NOT EXISTS "start_latitude" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "start_longitude" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "end_latitude" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "end_longitude" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "fare_amount" DECIMAL(10, 2);
