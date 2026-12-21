-- The catalog is read every 15 minutes, every hour, every 4 hours or every day: an interval that
-- is no longer a choice moves to the next one up, so it's never read more often than was picked.
UPDATE "settings" SET "catalog_refresh_minutes" = CASE
  WHEN "catalog_refresh_minutes" <= 15 THEN 15
  WHEN "catalog_refresh_minutes" <= 60 THEN 60
  WHEN "catalog_refresh_minutes" <= 240 THEN 240
  ELSE 1440
END
WHERE "catalog_refresh_minutes" NOT IN (15, 60, 240, 1440);
