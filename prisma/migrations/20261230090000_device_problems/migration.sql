-- AlterTable
ALTER TABLE "Device" ADD COLUMN     "problems" TEXT[] DEFAULT ARRAY[]::TEXT[];

