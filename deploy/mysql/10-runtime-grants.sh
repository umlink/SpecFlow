#!/bin/sh
set -eu
# Runs only on a newly initialized volume. Never repeat initialization on existing data.
MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql --protocol=socket -uroot <<'SQL'
REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'krflow'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON krflow.* TO 'krflow'@'%';
SQL
