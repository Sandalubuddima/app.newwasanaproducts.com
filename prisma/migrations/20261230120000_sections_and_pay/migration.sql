-- CreateEnum
CREATE TYPE "PayDecisionKind" AS ENUM ('FULL', 'HALF', 'NONE', 'AMOUNT');

-- CreateEnum
CREATE TYPE "PayDayStatus" AS ENUM ('DRAFT', 'APPROVED', 'LOCKED');

-- CreateEnum
CREATE TYPE "PayEntryKind" AS ENUM ('ADVANCE', 'PLUS', 'MINUS', 'OPENING', 'SETTLEMENT', 'DAY_CHANGE');

-- CreateEnum
CREATE TYPE "PayAccount" AS ENUM ('PAY', 'RUNNING');

-- CreateTable
CREATE TABLE "PaySection" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameSi" TEXT,
    "sort" SERIAL NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaySection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayItem" (
    "id" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameSi" TEXT,
    "unit" TEXT,
    "sort" SERIAL NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayValue" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "sectionId" TEXT,
    "itemId" TEXT,
    "employeeId" TEXT,
    "value" TEXT,
    "oldValue" TEXT,
    "startDate" DATE NOT NULL,
    "note" TEXT,
    "byUserId" TEXT NOT NULL,
    "byName" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayValue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayConfirmation" (
    "id" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "itemId" TEXT,
    "confirmedAt" TIMESTAMPTZ(3),
    "byUserId" TEXT,
    "byName" TEXT,

    CONSTRAINT "PayConfirmation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaySectionMove" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "sectionId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "byUserId" TEXT NOT NULL,
    "byName" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaySectionMove_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayDecision" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "kind" "PayDecisionKind" NOT NULL,
    "cents" INTEGER,
    "reason" TEXT NOT NULL,
    "byUserId" TEXT NOT NULL,
    "byName" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayDecision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionEntry" (
    "id" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "quantity" DECIMAL(12,2) NOT NULL,
    "byUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductionEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionWorker" (
    "entryId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,

    CONSTRAINT "ProductionWorker_pkey" PRIMARY KEY ("entryId","employeeId")
);

-- CreateTable
CREATE TABLE "PayDay" (
    "id" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "status" "PayDayStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 0,
    "result" JSONB,
    "approvedAt" TIMESTAMPTZ(3),
    "approvedBy" TEXT,
    "lockedAt" TIMESTAMPTZ(3),
    "lockedBy" TEXT,

    CONSTRAINT "PayDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayDayChange" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "payDayId" TEXT NOT NULL,
    "accepted" BOOLEAN NOT NULL,
    "result" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "byUserId" TEXT NOT NULL,
    "byName" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayDayChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayEntry" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "date" DATE NOT NULL,
    "account" "PayAccount" NOT NULL,
    "kind" "PayEntryKind" NOT NULL,
    "component" TEXT,
    "employeeId" TEXT,
    "sectionId" TEXT,
    "cents" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "reversesId" TEXT,
    "byUserId" TEXT NOT NULL,
    "byName" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaySection_name_key" ON "PaySection"("name");

-- CreateIndex
CREATE UNIQUE INDEX "PayItem_sectionId_name_key" ON "PayItem"("sectionId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "PayValue_seq_key" ON "PayValue"("seq");

-- CreateIndex
CREATE INDEX "PayValue_key_startDate_idx" ON "PayValue"("key", "startDate");

-- CreateIndex
CREATE INDEX "PayValue_employeeId_idx" ON "PayValue"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "PayConfirmation_itemId_key" ON "PayConfirmation"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "PaySectionMove_employeeId_date_key" ON "PaySectionMove"("employeeId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "PayDecision_employeeId_date_key" ON "PayDecision"("employeeId", "date");

-- CreateIndex
CREATE INDEX "ProductionEntry_date_sectionId_idx" ON "ProductionEntry"("date", "sectionId");

-- CreateIndex
CREATE INDEX "ProductionWorker_employeeId_idx" ON "ProductionWorker"("employeeId");

-- CreateIndex
CREATE INDEX "PayDay_date_status_idx" ON "PayDay"("date", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PayDay_sectionId_date_key" ON "PayDay"("sectionId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "PayDayChange_seq_key" ON "PayDayChange"("seq");

-- CreateIndex
CREATE INDEX "PayDayChange_payDayId_idx" ON "PayDayChange"("payDayId");

-- CreateIndex
CREATE UNIQUE INDEX "PayEntry_seq_key" ON "PayEntry"("seq");

-- CreateIndex
CREATE UNIQUE INDEX "PayEntry_reversesId_key" ON "PayEntry"("reversesId");

-- CreateIndex
CREATE INDEX "PayEntry_employeeId_date_idx" ON "PayEntry"("employeeId", "date");

-- CreateIndex
CREATE INDEX "PayEntry_sectionId_date_idx" ON "PayEntry"("sectionId", "date");

-- AddForeignKey
ALTER TABLE "PayItem" ADD CONSTRAINT "PayItem_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "PaySection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayValue" ADD CONSTRAINT "PayValue_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "PaySection"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayValue" ADD CONSTRAINT "PayValue_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "PayItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayValue" ADD CONSTRAINT "PayValue_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayConfirmation" ADD CONSTRAINT "PayConfirmation_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "PayItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaySectionMove" ADD CONSTRAINT "PaySectionMove_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaySectionMove" ADD CONSTRAINT "PaySectionMove_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "PaySection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayDecision" ADD CONSTRAINT "PayDecision_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionEntry" ADD CONSTRAINT "ProductionEntry_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "PaySection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionEntry" ADD CONSTRAINT "ProductionEntry_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "PayItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionWorker" ADD CONSTRAINT "ProductionWorker_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "ProductionEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionWorker" ADD CONSTRAINT "ProductionWorker_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayDay" ADD CONSTRAINT "PayDay_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "PaySection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayDayChange" ADD CONSTRAINT "PayDayChange_payDayId_fkey" FOREIGN KEY ("payDayId") REFERENCES "PayDay"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayEntry" ADD CONSTRAINT "PayEntry_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayEntry" ADD CONSTRAINT "PayEntry_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "PaySection"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayEntry" ADD CONSTRAINT "PayEntry_reversesId_fkey" FOREIGN KEY ("reversesId") REFERENCES "PayEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- A value belongs to at most one section, item or employee.
ALTER TABLE "PayValue" ADD CONSTRAINT "PayValue_one_subject" CHECK (num_nonnulls("sectionId", "itemId", "employeeId") <= 1);
ALTER TABLE "PayDecision" ADD CONSTRAINT "PayDecision_amount" CHECK (("kind" = 'AMOUNT') = ("cents" IS NOT NULL));
ALTER TABLE "PayEntry" ADD CONSTRAINT "PayEntry_owner" CHECK ("employeeId" IS NOT NULL OR ("sectionId" IS NOT NULL AND "account" = 'RUNNING'));
ALTER TABLE "PayDay" ADD CONSTRAINT "PayDay_result" CHECK ("status" = 'DRAFT' OR "result" IS NOT NULL);

-- Pay history and money entries are append only.
CREATE TRIGGER "PayValue_append_only" BEFORE UPDATE OR DELETE ON "PayValue"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "PayEntry_append_only" BEFORE UPDATE OR DELETE ON "PayEntry"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();
CREATE TRIGGER "PayDayChange_append_only" BEFORE UPDATE OR DELETE ON "PayDayChange"
  FOR EACH ROW EXECUTE FUNCTION "reject_change"();

-- A locked day keeps its status and its copy of the calculation for ever.
CREATE FUNCTION "keep_locked_day"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'This pay day is locked';
  END IF;
  IF (NEW."status", NEW."result", NEW."sectionId", NEW."date") IS DISTINCT FROM (OLD."status", OLD."result", OLD."sectionId", OLD."date") THEN
    RAISE EXCEPTION 'This pay day is locked';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "PayDay_locked" BEFORE UPDATE OR DELETE ON "PayDay"
  FOR EACH ROW WHEN (OLD."status" = 'LOCKED') EXECUTE FUNCTION "keep_locked_day"();
