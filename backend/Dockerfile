# Build multi-tahap: Maven membuat fat jar, lalu JRE ramping menjalankannya.
# Konteks build harus folder backend/ (lihat docker-compose.yml di root repo).
FROM maven:3.9-eclipse-temurin-25 AS build
WORKDIR /build
COPY pom.xml .
RUN mvn -q -B dependency:go-offline
COPY src ./src
RUN mvn -q -B -DskipTests package

FROM eclipse-temurin:25-jre
WORKDIR /app
RUN useradd --system --home /app --shell /usr/sbin/nologin gakbisa \
    && mkdir -p /app/uploads /app/mail-outbox \
    && chown -R gakbisa:gakbisa /app
COPY --from=build --chown=gakbisa:gakbisa /build/target/*.jar /app/gakbisa.jar
USER gakbisa

# Nilai sebenarnya diisi lewat environment (docker compose / -e / orchestrator).
# Berkas .env sengaja tidak disalin: rahasia tidak ikut ke dalam image.
ENV SPRING_PROFILES_ACTIVE=prod \
    MAIL_OUTBOX_DIR=/app/mail-outbox \
    JAVA_OPTS="-XX:MaxRAMPercentage=75 -XX:+ExitOnOutOfMemoryError"

EXPOSE 8080
# /dev/tcp hanya ada di bash (dash pada /bin/sh tidak mendukung), jadi pakai bash.
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
    CMD ["/bin/bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/8080; printf 'GET /login HTTP/1.0\\r\\nHost: localhost\\r\\n\\r\\n' >&3; head -1 <&3 | grep -q '200'"]
ENTRYPOINT ["/bin/sh", "-c", "exec java $JAVA_OPTS -jar /app/gakbisa.jar"]