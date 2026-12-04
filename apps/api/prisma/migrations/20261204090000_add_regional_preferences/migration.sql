-- CreateEnum
CREATE TYPE "DistanceUnit" AS ENUM ('KM', 'MI');

-- CreateEnum
CREATE TYPE "VolumeUnit" AS ENUM ('L', 'US_GAL', 'IMP_GAL');

-- CreateEnum
CREATE TYPE "EfficiencyUnit" AS ENUM ('KM_PER_L', 'MPG_US', 'MPG_UK', 'L_PER_100KM');

-- CreateEnum
CREATE TYPE "DateFormat" AS ENUM ('DMY', 'MDY', 'YMD');

-- AlterTable
ALTER TABLE "user_preferences" ADD COLUMN     "currency" CHAR(3) NOT NULL DEFAULT 'INR',
ADD COLUMN     "date_format" "DateFormat" NOT NULL DEFAULT 'DMY',
ADD COLUMN     "distance_unit" "DistanceUnit" NOT NULL DEFAULT 'KM',
ADD COLUMN     "efficiency_unit" "EfficiencyUnit" NOT NULL DEFAULT 'KM_PER_L',
ADD COLUMN     "locale" VARCHAR(35) NOT NULL DEFAULT 'en-IN',
ADD COLUMN     "time_zone" VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
ADD COLUMN     "volume_unit" "VolumeUnit" NOT NULL DEFAULT 'L';

-- Hand-written: an ISO 4217 code. The API also limits it to the supported list.
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$');
