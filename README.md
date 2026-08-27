# 🖥️ ISAALAB Dashboard

> Panel de monitoreo ligero para servidores Linux con Docker

![Version](https://img.shields.io/badge/version-1.0.0-blue)
![Java](https://img.shields.io/badge/Java-21-orange)
![Spring Boot](https://img.shields.io/badge/Spring%20Boot-3.4.4-green)

## 🚀 Características

- 📊 **Monitoreo del servidor** — CPU, RAM, disco, uptime en tiempo real + detalles (kernel, OS, modelo de CPU, load)
- 🐳 **Gestión de contenedores Docker** — Listar, iniciar, detener, pausar, reanudar, reiniciar y eliminar
- 📦 **Contenedores agrupados** — Agrupación por proyecto (compose), acciones por grupo y colapso/expansión
- 📋 **Logs en vivo** — Visualizar logs con carga incremental y descarga
- 🔍 **Inspección de contenedores** — `docker inspect` desde el panel
- ⌨ **Ejecución de comandos** — Ejecutar comandos dentro de un contenedor desde el panel
- 🧹 **Limpieza** — Prune de contenedores detenidos e imágenes del host
- 📈 **Gráficas en tiempo real** — Historial de CPU y RAM con Chart.js
- 🔎 **Filtro de contenedores** — Búsqueda en tiempo real
- 🌙 **Tema claro/oscuro** — Toggle de tema
- 🌐 **Internacionalización** — Español / English
- 🔐 **Autenticación básica** — Acceso seguro a la API
- 🖥 **Control de monitor** — Encender/apagar monitor vía vbetool
- ⚡ **Apagado/reinicio** — Acciones inmediatas o programadas (con cancelación y cuenta regresiva)
- ⚙ **Gestión de procesos** — Listar y matar procesos
- 🚪 **Puertos abiertos** — Ver puertos en escucha
- ⚡ **Servicios systemd** — Listar y reiniciar servicios
- 📶 **Gestión WiFi** — Activar/desactivar tarjeta, escanear redes, conectar con contraseña, desconectar y olvidar redes guardadas
- 🌐 **Tailscale** — IP de Tailscale en el header

## 🛠️ Tecnologías

- **Java 21** + **Spring Boot 3.4.4**
- **Gradle** — Build tool
- **Docker** — Contenerización
- **Chart.js** — Gráficas en tiempo real
- **HTML + CSS + JS vanilla** — Frontend

## 🚀 Inicio rápido

```bash
# Clonar
git clone https://github.com/millanda29/isaalab-dashboard.git
cd isaalab-dashboard

# Construir y ejecutar con Docker
docker compose up -d --build

# Abrir
http://localhost:8080
```

## 🔐 Credenciales

> Las credenciales no están versionadas. Se definen localmente en el archivo `.env` del proyecto
> (ignorado por git) con las variables:
>
> ```
> APP_SECURITY_USERNAME=tu_usuario
> APP_SECURITY_PASSWORD=tu_password
> ```
>
> ⚠️ Rota el password si antes estaba hardcodeado en este repositorio.

## 📡 API

| Método | Endpoint | Descripción |
|--------|----------|-------------|
| GET | `/api/system` | CPU, RAM, disco, uptime |
| GET | `/api/system/details` | Hostname, kernel, OS, modelo de CPU, load |
| GET | `/api/docker/containers` | Listar contenedores |
| GET | `/api/docker/containers/grouped` | Contenedores agrupados por proyecto |
| GET | `/api/docker/stats` | Stats por contenedor |
| GET | `/api/docker/logs/{id}` | Logs de contenedor |
| GET | `/api/docker/inspect/{id}` | Inspeccionar contenedor |
| GET | `/api/docker/images` | Listar imágenes Docker |
| POST | `/api/docker/start/{id}` | Iniciar contenedor |
| POST | `/api/docker/stop/{id}` | Detener contenedor |
| POST | `/api/docker/restart/{id}` | Reiniciar contenedor |
| POST | `/api/docker/pause/{id}` | Pausar contenedor |
| POST | `/api/docker/unpause/{id}` | Reanudar contenedor |
| POST | `/api/docker/remove/{id}` | Eliminar contenedor (`?force=true`) |
| POST | `/api/docker/prune` | Eliminar contenedores detenidos |
| POST | `/api/docker/batch` | Acción en lote `{action, ids}` |
| POST | `/api/docker/exec/{id}` | Ejecutar comando en contenedor `{command}` |
| GET | `/api/docker/networks` | Listar redes Docker |
| GET | `/api/docker/networks/{id}` | Inspeccionar red con contenedores conectados |
| GET | `/api/system/ip` | IP local + Tailscale |
| GET | `/api/system/ports` | Puertos abiertos |
| GET | `/api/system/processes` | Lista de procesos |
| POST | `/api/system/processes/{pid}/kill` | Matar proceso |
| GET | `/api/system/services` | Servicios systemd |
| POST | `/api/system/services/{name}/restart` | Reiniciar servicio |
| POST | `/api/system/monitor/on` | Encender monitor |
| POST | `/api/system/monitor/off` | Apagar monitor |
| POST | `/api/system/power/reboot` | Reiniciar servidor ahora |
| POST | `/api/system/power/shutdown` | Apagar servidor ahora |
| POST | `/api/system/power/reboot/schedule?minutes=30` | Programar reinicio |
| POST | `/api/system/power/shutdown/schedule?minutes=30` | Programar apagado |
| POST | `/api/system/power/cancel` | Cancelar apagado/reinicio programado |
| GET | `/api/system/power/status` | Estado del apagado programado |
| GET | `/api/wifi/status` | Estado de la tarjeta WiFi |
| POST | `/api/wifi/enable` | Activar tarjeta WiFi |
| POST | `/api/wifi/disable` | Desactivar tarjeta WiFi |
| GET | `/api/wifi/scan` | Escanear redes WiFi disponibles |
| POST | `/api/wifi/connect` | Conectar a red `{ssid, password}` |
| POST | `/api/wifi/disconnect` | Desconectar red actual |
| GET | `/api/wifi/connections` | Redes guardadas |
| POST | `/api/wifi/forget/{name}` | Olvidar red guardada |

## ⚙️ Preparación en servidor

Para que funcionen monitor on/off, reboot, shutdown, programación de energía y WiFi:

```bash
# El dashboard se ejecuta en modo privilegiado con pid: host, por lo que los
# comandos de energía y WiFi se ejecutan en el host vía nsenter como root.

# Para control de monitor
sudo apt install -y vbetool

# Para gestión WiFi el host debe tener wpa_supplicant (estándar en Debian/Ubuntu)
sudo apt install -y wpasupplicant dhcpcd
```

> La gestión WiFi usa `wpa_supplicant`/`wpa_cli` (no requiere NetworkManager): el dashboard levanta la tarjeta con `ip link`, escanea/conecta con `wpa_cli` y obtiene IP con `dhcpcd`. La configuración se guarda en `/etc/wpa_supplicant/wpa_supplicant-<interfaz>.conf`.

## 📁 Estructura

```
src/main/java/com/isaalab/dashboard/
├── config/SecurityConfig.java
├── docker/
│   ├── ContainerInfo.java
│   ├── DockerController.java
│   ├── DockerLogsService.java
│   ├── DockerService.java
│   └── DockerStatsService.java
├── system/
│   ├── SystemController.java
│   ├── SystemInfo.java
│   ├── SystemService.java
│   ├── PowerService.java
│   ├── ProcessService.java
│   ├── WifiService.java
│   └── WifiController.java
└── dashboard/DashboardController.java
```

## 📄 Licencia

MIT
