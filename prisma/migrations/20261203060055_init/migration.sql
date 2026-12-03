-- CreateTable
CREATE TABLE `leads` (
    `id` VARCHAR(191) NOT NULL,
    `submissionKey` VARCHAR(64) NOT NULL,
    `conversionId` VARCHAR(40) NOT NULL,
    `fullName` VARCHAR(120) NOT NULL,
    `phoneE164` VARCHAR(16) NOT NULL,
    `email` VARCHAR(254) NULL,
    `zip` CHAR(5) NOT NULL,
    `product` ENUM('HOME_AUTO', 'AUTO', 'HOME', 'LIFE') NOT NULL,
    `landingProduct` ENUM('HOME_AUTO', 'AUTO', 'HOME', 'LIFE') NOT NULL,
    `alsoLifeInterest` BOOLEAN NOT NULL DEFAULT false,
    `callbackWindow` ENUM('ASAP', 'MORNING', 'AFTERNOON', 'EVENING') NOT NULL,
    `utahConfirmed` BOOLEAN NOT NULL,
    `source` VARCHAR(64) NOT NULL,
    `status` ENUM('NEW', 'CONTACTED', 'QUALIFIED', 'QUOTED', 'BOUND', 'LOST', 'APPLICATION_SUBMITTED', 'POLICY_ISSUED') NOT NULL DEFAULT 'NEW',
    `callAttemptCount` INTEGER NOT NULL DEFAULT 0,
    `firstContactAt` DATETIME(3) NULL,
    `qualifiedAt` DATETIME(3) NULL,
    `quotedAt` DATETIME(3) NULL,
    `boundAt` DATETIME(3) NULL,
    `lostAt` DATETIME(3) NULL,
    `applicationSubmittedAt` DATETIME(3) NULL,
    `policyIssuedAt` DATETIME(3) NULL,
    `ipHash` CHAR(64) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `leads_submissionKey_key`(`submissionKey`),
    UNIQUE INDEX `leads_conversionId_key`(`conversionId`),
    INDEX `leads_createdAt_idx`(`createdAt`),
    INDEX `leads_status_idx`(`status`),
    INDEX `leads_product_idx`(`product`),
    INDEX `leads_source_createdAt_idx`(`source`, `createdAt`),
    INDEX `leads_phoneE164_product_createdAt_idx`(`phoneE164`, `product`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `lead_attributions` (
    `id` VARCHAR(191) NOT NULL,
    `leadId` VARCHAR(191) NOT NULL,
    `landingPath` VARCHAR(255) NOT NULL,
    `referrerHost` VARCHAR(255) NULL,
    `utmSource` VARCHAR(255) NULL,
    `utmMedium` VARCHAR(255) NULL,
    `utmCampaign` VARCHAR(255) NULL,
    `utmTerm` VARCHAR(255) NULL,
    `utmContent` VARCHAR(255) NULL,
    `gclid` VARCHAR(255) NULL,
    `gbraid` VARCHAR(255) NULL,
    `wbraid` VARCHAR(255) NULL,
    `clickIdsPermitted` BOOLEAN NOT NULL DEFAULT true,
    `firstSeenAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `lead_attributions_leadId_key`(`leadId`),
    INDEX `lead_attributions_gclid_idx`(`gclid`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `lead_events` (
    `id` VARCHAR(191) NOT NULL,
    `leadId` VARCHAR(191) NOT NULL,
    `type` ENUM('CREATED', 'STATUS_CHANGE', 'LIFE_MILESTONE', 'CALL_ATTEMPT', 'FIRST_CONTACT', 'CONSENT_REVOKED', 'AI_CALL', 'NOTE') NOT NULL,
    `fromStatus` ENUM('NEW', 'CONTACTED', 'QUALIFIED', 'QUOTED', 'BOUND', 'LOST', 'APPLICATION_SUBMITTED', 'POLICY_ISSUED') NULL,
    `toStatus` ENUM('NEW', 'CONTACTED', 'QUALIFIED', 'QUOTED', 'BOUND', 'LOST', 'APPLICATION_SUBMITTED', 'POLICY_ISSUED') NULL,
    `detail` VARCHAR(255) NULL,
    `staffUserId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `lead_events_leadId_createdAt_idx`(`leadId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `call_attempts` (
    `id` VARCHAR(191) NOT NULL,
    `leadId` VARCHAR(191) NOT NULL,
    `outcome` ENUM('NO_ANSWER', 'LEFT_VOICEMAIL', 'BUSY', 'WRONG_NUMBER', 'CONNECTED') NOT NULL,
    `note` VARCHAR(500) NULL,
    `staffUserId` VARCHAR(191) NULL,
    `attemptedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `call_attempts_leadId_attemptedAt_idx`(`leadId`, `attemptedAt`),
    INDEX `call_attempts_attemptedAt_idx`(`attemptedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notification_jobs` (
    `id` VARCHAR(191) NOT NULL,
    `leadId` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(40) NOT NULL,
    `status` ENUM('PENDING', 'PROCESSING', 'SENT', 'FAILED', 'DEAD') NOT NULL DEFAULT 'PENDING',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `maxAttempts` INTEGER NOT NULL DEFAULT 8,
    `nextAttemptAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lockedUntil` DATETIME(3) NULL,
    `lastError` VARCHAR(500) NULL,
    `provider` VARCHAR(20) NULL,
    `providerMessageId` VARCHAR(120) NULL,
    `sentAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `notification_jobs_status_nextAttemptAt_idx`(`status`, `nextAttemptAt`),
    INDEX `notification_jobs_leadId_idx`(`leadId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `call_consents` (
    `id` VARCHAR(191) NOT NULL,
    `leadId` VARCHAR(191) NOT NULL,
    `consentText` TEXT NOT NULL,
    `consentVersion` VARCHAR(64) NOT NULL,
    `phoneE164` VARCHAR(16) NOT NULL,
    `grantedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `revokedAt` DATETIME(3) NULL,
    `revokedReason` VARCHAR(120) NULL,
    `ipHash` CHAR(64) NULL,

    UNIQUE INDEX `call_consents_leadId_key`(`leadId`),
    INDEX `call_consents_phoneE164_idx`(`phoneE164`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `phone_suppressions` (
    `phoneE164` VARCHAR(16) NOT NULL,
    `reason` VARCHAR(120) NOT NULL,
    `createdById` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`phoneE164`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ai_call_jobs` (
    `id` VARCHAR(191) NOT NULL,
    `leadId` VARCHAR(191) NOT NULL,
    `status` ENUM('SCHEDULED', 'DIALING', 'RECONCILING', 'CALL_CREATED', 'IN_PROGRESS', 'COMPLETED', 'FAILED', 'SKIPPED', 'CANCELLED', 'LEFT_FOR_AGENT') NOT NULL DEFAULT 'SCHEDULED',
    `scheduledFor` DATETIME(3) NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `lockedUntil` DATETIME(3) NULL,
    `nextCheckAt` DATETIME(3) NULL,
    `dialStartedAt` DATETIME(3) NULL,
    `vapiCallId` VARCHAR(64) NULL,
    `providerStatus` VARCHAR(40) NULL,
    `endedReason` VARCHAR(120) NULL,
    `outcome` VARCHAR(40) NULL,
    `confirmedCallbackText` VARCHAR(200) NULL,
    `skipReason` VARCHAR(120) NULL,
    `lastError` VARCHAR(500) NULL,
    `endedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ai_call_jobs_vapiCallId_key`(`vapiCallId`),
    INDEX `ai_call_jobs_status_scheduledFor_idx`(`status`, `scheduledFor`),
    INDEX `ai_call_jobs_status_nextCheckAt_idx`(`status`, `nextCheckAt`),
    INDEX `ai_call_jobs_leadId_idx`(`leadId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `webhook_events` (
    `id` VARCHAR(191) NOT NULL,
    `provider` VARCHAR(20) NOT NULL,
    `dedupeKey` VARCHAR(64) NOT NULL,
    `type` VARCHAR(64) NOT NULL,
    `receivedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `processedAt` DATETIME(3) NULL,

    UNIQUE INDEX `webhook_events_dedupeKey_key`(`dedupeKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `staff_users` (
    `id` VARCHAR(191) NOT NULL,
    `email` VARCHAR(254) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `passwordHash` VARCHAR(100) NOT NULL,
    `role` ENUM('ADMIN', 'AGENT') NOT NULL DEFAULT 'AGENT',
    `active` BOOLEAN NOT NULL DEFAULT true,
    `lastSignInAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `staff_users_email_key`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `campaign_spend` (
    `id` VARCHAR(191) NOT NULL,
    `source` VARCHAR(64) NOT NULL,
    `periodStart` DATE NOT NULL,
    `periodEnd` DATE NOT NULL,
    `amountCents` INTEGER NOT NULL,
    `note` VARCHAR(255) NULL,
    `createdById` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `campaign_spend_periodStart_periodEnd_idx`(`periodStart`, `periodEnd`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `giveaway_baselines` (
    `id` VARCHAR(191) NOT NULL,
    `label` VARCHAR(80) NOT NULL,
    `periodStart` DATE NOT NULL,
    `periodEnd` DATE NOT NULL,
    `requests` INTEGER NOT NULL,
    `contacted` INTEGER NOT NULL,
    `quoted` INTEGER NOT NULL,
    `bound` INTEGER NOT NULL,
    `costCents` INTEGER NULL,
    `note` VARCHAR(255) NULL,
    `createdById` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `rate_limit_buckets` (
    `key` VARCHAR(128) NOT NULL,
    `count` INTEGER NOT NULL DEFAULT 0,
    `expiresAt` DATETIME(3) NOT NULL,

    INDEX `rate_limit_buckets_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `lead_attributions` ADD CONSTRAINT `lead_attributions_leadId_fkey` FOREIGN KEY (`leadId`) REFERENCES `leads`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lead_events` ADD CONSTRAINT `lead_events_leadId_fkey` FOREIGN KEY (`leadId`) REFERENCES `leads`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lead_events` ADD CONSTRAINT `lead_events_staffUserId_fkey` FOREIGN KEY (`staffUserId`) REFERENCES `staff_users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `call_attempts` ADD CONSTRAINT `call_attempts_leadId_fkey` FOREIGN KEY (`leadId`) REFERENCES `leads`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `call_attempts` ADD CONSTRAINT `call_attempts_staffUserId_fkey` FOREIGN KEY (`staffUserId`) REFERENCES `staff_users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notification_jobs` ADD CONSTRAINT `notification_jobs_leadId_fkey` FOREIGN KEY (`leadId`) REFERENCES `leads`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `call_consents` ADD CONSTRAINT `call_consents_leadId_fkey` FOREIGN KEY (`leadId`) REFERENCES `leads`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ai_call_jobs` ADD CONSTRAINT `ai_call_jobs_leadId_fkey` FOREIGN KEY (`leadId`) REFERENCES `leads`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
