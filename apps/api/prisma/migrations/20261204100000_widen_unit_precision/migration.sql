-- Regional preferences: precise enough that values typed in gallons and MPG convert to litres
-- and km per litre without drifting. Only widens: every stored value stays as it is.

-- AlterTable
ALTER TABLE "vehicles" ALTER COLUMN "fuel_tank_capacity_l" SET DATA TYPE DECIMAL(4,1);

-- AlterTable
ALTER TABLE "fuel_entries" ALTER COLUMN "price_per_unit" SET DATA TYPE DECIMAL(13,6);

-- AlterTable
ALTER TABLE "trips" ALTER COLUMN "est_mileage" SET DATA TYPE DECIMAL(7,4),
ALTER COLUMN "est_fuel_price" SET DATA TYPE DECIMAL(11,6);

