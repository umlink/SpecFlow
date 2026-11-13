-- requirement_content_changed exceeds the original 24-character notification type column.
ALTER TABLE `notifications` MODIFY `type` VARCHAR(32) NOT NULL;
ALTER TABLE `notification_preferences` MODIFY `type` VARCHAR(32) NOT NULL;
