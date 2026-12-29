-- CreateEnum
CREATE TYPE "MachineState" AS ENUM ('UNKNOWN', 'ONLINE', 'OFFLINE', 'LOGIN_FAILED');

-- CreateEnum
CREATE TYPE "DeviceJobType" AS ENUM ('UPSERT_USER', 'DELETE_USER');

-- CreateEnum
CREATE TYPE "DeviceJobStatus" AS ENUM ('PENDING', 'SENDING', 'DONE', 'FAILED', 'REPLACED');

-- AlterTable
ALTER TABLE "Device" ADD COLUMN     "machineState" "MachineState" NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "piSeenAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "deviceIdLinked" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "DeviceJob" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "deviceId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "deviceUserId" TEXT NOT NULL,
    "type" "DeviceJobType" NOT NULL,
    "name" TEXT NOT NULL,
    "status" "DeviceJobStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMPTZ(3),
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMPTZ(3),
    "finishedAt" TIMESTAMPTZ(3),

    CONSTRAINT "DeviceJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceUser" (
    "deviceId" TEXT NOT NULL,
    "deviceUserId" TEXT NOT NULL,
    "fingerprint" BOOLEAN,
    "checkedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DeviceUser_pkey" PRIMARY KEY ("deviceId","deviceUserId")
);

-- CreateIndex
CREATE INDEX "DeviceJob_deviceId_status_nextAttemptAt_idx" ON "DeviceJob"("deviceId", "status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "DeviceJob_deviceId_deviceUserId_seq_idx" ON "DeviceJob"("deviceId", "deviceUserId", "seq");

-- CreateIndex
CREATE INDEX "DeviceJob_employeeId_idx" ON "DeviceJob"("employeeId");

-- AddForeignKey
ALTER TABLE "DeviceJob" ADD CONSTRAINT "DeviceJob_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceJob" ADD CONSTRAINT "DeviceJob_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceUser" ADD CONSTRAINT "DeviceUser_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Numbers for people on the machine. A sequence never gives the same number twice.
-- Starts at 1001 to stay clear of small numbers typed on the machine by hand.
CREATE SEQUENCE "device_user_id_seq" AS INTEGER START WITH 1001;
