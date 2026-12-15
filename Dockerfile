# =========================
# Etapa de compilación
# =========================
FROM gradle:8.14.2-jdk21 AS builder

WORKDIR /app

COPY build.gradle.kts settings.gradle.kts ./
COPY gradle ./gradle
RUN gradle dependencies --no-daemon || true

COPY src ./src
RUN gradle bootJar --no-daemon

# =========================
# CLI ligero de Docker (sin daemon)
# =========================
FROM docker:cli AS docker-cli

# =========================
# Etapa de ejecución optimizada
# =========================
FROM eclipse-temurin:21-jre

COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker

WORKDIR /app

COPY --from=builder /app/build/libs/*.jar app.jar

EXPOSE 8080

ENTRYPOINT ["java", "-Xms48m", "-Xmx192m", "-XX:+UseSerialGC", "-XX:+TieredCompilation", "-XX:TieredStopAtLevel=1", "-Djava.security.egd=file:/dev/./urandom", "-jar", "app.jar"]
