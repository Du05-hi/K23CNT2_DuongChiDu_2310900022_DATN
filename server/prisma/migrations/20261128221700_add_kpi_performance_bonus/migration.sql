-- AlterTable
ALTER TABLE `payrollrecord` ADD COLUMN `kpiMultiplier` DOUBLE NOT NULL DEFAULT 1,
    ADD COLUMN `kpiRank` VARCHAR(191) NULL,
    ADD COLUMN `performanceBonus` DOUBLE NOT NULL DEFAULT 0;
