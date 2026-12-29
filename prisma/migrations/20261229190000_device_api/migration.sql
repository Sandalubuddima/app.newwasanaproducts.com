-- CreateEnum
CREATE TYPE "PunchFlag" AS ENUM ('FUTURE', 'OLD');

-- AlterTable
ALTER TABLE "Device" ADD COLUMN     "clockOffsetSeconds" INTEGER,
ADD COLUMN     "keyCreatedAt" TIMESTAMPTZ(3),
ADD COLUMN     "keyHash" TEXT;

-- AlterTable
ALTER TABLE "PunchEvent" ADD COLUMN     "flag" "PunchFlag";

-- CreateTable
CREATE TABLE "DeviceUserLink" (
    "deviceUserId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeviceUserLink_pkey" PRIMARY KEY ("deviceUserId")
);

-- CreateTable
CREATE TABLE "PunchReview" (
    "punchEventId" TEXT NOT NULL,
    "accepted" BOOLEAN NOT NULL,
    "byUserId" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PunchReview_pkey" PRIMARY KEY ("punchEventId")
);

-- CreateIndex
CREATE INDEX "DeviceUserLink_employeeId_idx" ON "DeviceUserLink"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "Device_keyHash_key" ON "Device"("keyHash");

-- AddForeignKey
ALTER TABLE "DeviceUserLink" ADD CONSTRAINT "DeviceUserLink_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PunchReview" ADD CONSTRAINT "PunchReview_punchEventId_fkey" FOREIGN KEY ("punchEventId") REFERENCES "PunchEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

