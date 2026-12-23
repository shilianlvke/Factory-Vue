# syntax=docker/dockerfile:1
# 一次性初始化工具，与游戏镜像分开，不写入数据库凭据。
FROM eclipse-temurin:17-jdk
WORKDIR /work
ADD --checksum=sha256:6e0e4cc2d8cae902084f8a2b18728b073a6fd9d1f87c9d8bff8f298c18185b93 https://repo.maven.apache.org/maven2/org/postgresql/postgresql/42.7.13/postgresql-42.7.13.jar /work/postgresql.jar
COPY TestDatabase.java init-dictionary.sql grant-test.sql database/
COPY migrations/ database/migrations/
ENV PGHOST=127.0.0.1 PGPORT=5432 PGDATABASE=test PGUSER=factory_test_owner PGPASSWORD_FILE=-
ENTRYPOINT ["java","-cp","postgresql.jar","database/TestDatabase.java","initialize"]
