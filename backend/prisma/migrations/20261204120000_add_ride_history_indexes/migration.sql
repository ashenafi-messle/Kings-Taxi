CREATE INDEX IF NOT EXISTS "bookings_passenger_id_created_at_idx"
ON "bookings"("passenger_id", "created_at");

CREATE INDEX IF NOT EXISTS "bookings_driver_id_created_at_idx"
ON "bookings"("driver_id", "created_at");

CREATE INDEX IF NOT EXISTS "bookings_subcity_id_created_at_idx"
ON "bookings"("subcity_id", "created_at");

CREATE INDEX IF NOT EXISTS "bookings_booking_status_created_at_idx"
ON "bookings"("booking_status", "created_at");

CREATE INDEX IF NOT EXISTS "hotel_bookings_booking_status_created_at_idx"
ON "hotel_bookings"("booking_status", "created_at");

CREATE INDEX IF NOT EXISTS "hotel_bookings_payment_status_created_at_idx"
ON "hotel_bookings"("payment_status", "created_at");

CREATE INDEX IF NOT EXISTS "heritage_tour_bookings_booking_status_created_at_idx"
ON "heritage_tour_bookings"("booking_status", "created_at");

CREATE INDEX IF NOT EXISTS "heritage_tour_bookings_payment_status_created_at_idx"
ON "heritage_tour_bookings"("payment_status", "created_at");

CREATE INDEX IF NOT EXISTS "payments_payment_status_created_at_idx"
ON "payments"("payment_status", "created_at");
