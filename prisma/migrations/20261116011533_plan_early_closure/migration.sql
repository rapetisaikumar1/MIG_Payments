-- CreateEnum
CREATE TYPE "ClosureReason" AS ENUM ('JOB_LOSS', 'SETTLEMENT', 'WRITE_OFF', 'OTHER');

-- AlterEnum
ALTER TYPE "PlanStatus" ADD VALUE 'CLOSED_EARLY';

-- AlterTable
ALTER TABLE "Instalment" ADD COLUMN     "waived" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "PaymentPlan" ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "closedById" TEXT,
ADD COLUMN     "closureDate" DATE,
ADD COLUMN     "closureNotes" TEXT,
ADD COLUMN     "closureReason" "ClosureReason";

-- AddForeignKey
ALTER TABLE "PaymentPlan" ADD CONSTRAINT "PaymentPlan_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
