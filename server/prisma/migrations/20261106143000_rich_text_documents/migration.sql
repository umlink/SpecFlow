-- AlterTable
ALTER TABLE `developer_client_guides` ADD COLUMN `documents_json` JSON NULL;

-- AlterTable
ALTER TABLE `requirements` ADD COLUMN `documents_json` JSON NULL;

-- AlterTable
ALTER TABLE `tasks` ADD COLUMN `documents_json` JSON NULL;

-- AlterTable
ALTER TABLE `defects` ADD COLUMN `documents_json` JSON NULL;

