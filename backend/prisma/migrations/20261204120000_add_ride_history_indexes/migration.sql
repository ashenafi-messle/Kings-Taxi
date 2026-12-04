CREATE INDEX IF NOT EXISTS "bookings_passenger_id_created_at_idx"
ON "bookings"("passenger_id", "created_at");

CREATE INDEX IF NOT EXISTS "bookings_driver_id_created_at_idx"
ON "bookings"("driver_id", "created_at");

CREATE INDEX IF NOT EXISTS "bookings_subcity_id_created_at_idx"
ON "bookings"("subcity_id", "created_at");

CREATE INDEX IF NOT EXISTS "bookings_booking_status_created_at_idx"
ON "bookings"("booking_status", "created_at");
