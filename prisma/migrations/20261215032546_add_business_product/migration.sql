-- AlterTable
ALTER TABLE `leads` MODIFY `product` ENUM('HOME_AUTO', 'AUTO', 'HOME', 'LIFE', 'BUSINESS') NOT NULL,
    MODIFY `landingProduct` ENUM('HOME_AUTO', 'AUTO', 'HOME', 'LIFE', 'BUSINESS') NOT NULL;
