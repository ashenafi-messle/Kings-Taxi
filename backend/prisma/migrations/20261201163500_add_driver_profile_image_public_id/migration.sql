-- Add nullable Cloudinary public ID column to drivers table for safe asset replacement & cleanup
ALTER TABLE "drivers" ADD COLUMN IF NOT EXISTS "profile_image_public_id" VARCHAR(255);
