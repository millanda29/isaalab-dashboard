package com.isaalab.dashboard.system;

import org.springframework.stereotype.Service;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

@Service
public class PowerService {

    private static final String[] NSENTER = {"nsenter", "-t", "1", "-m", "-u", "-i", "-n", "-p", "--"};

    public Map<String, Object> monitorOff() throws IOException, InterruptedException {
        return execHost("vbetool", "dpms", "off");
    }

    public Map<String, Object> monitorOn() throws IOException, InterruptedException {
        return execHost("vbetool", "dpms", "on");
    }

    public Map<String, Object> monitorStatus() throws IOException, InterruptedException {
        String gui = execHostOutput("sh", "-c",
                "ps -eo comm --no-headers | grep -iE 'xorg|xwayland|weston|sway|gnome-shell|kwin|xfce4-session' | sort -u | head -3");
        String eff = execHostOutput("sh", "-c",
                "B=$(ls /sys/class/backlight/ 2>/dev/null | head -1); "
                + "if [ -n \"$B\" ]; then cat /sys/class/backlight/$B/brightness 2>/dev/null; else echo no_backlight; fi");
        String max = execHostOutput("sh", "-c",
                "B=$(ls /sys/class/backlight/ 2>/dev/null | head -1); "
                + "if [ -n \"$B\" ]; then cat /sys/class/backlight/$B/max_brightness 2>/dev/null; else echo 0; fi");
        String conn = execHostOutput("sh", "-c",
                "grep connected /sys/class/drm/*/status 2>/dev/null | head -3 | tr '\\n' ';' | sed 's/:connected/ connected;/g'");
        String hasVbetool = execHostOutput("sh", "-c", "which vbetool 2>/dev/null || echo no");

        boolean hasGui = !gui.trim().isEmpty();
        String b = eff.trim(), m = max.trim();
        int brightness = 0, maxBrightness = 0;
        try { brightness = Integer.parseInt(b); } catch (NumberFormatException ignored) {}
        try { maxBrightness = Integer.parseInt(m); } catch (NumberFormatException ignored) {}

        String state;
        if (hasGui) {
            state = (brightness > 0) ? "encendido" : "dormido";
        } else if (!conn.trim().isEmpty() && brightness > 0) {
            state = "encendido";
        } else if (brightness == 0) {
            state = "apagado";
        } else {
            state = "desconocido";
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("status", "ok");
        res.put("screen", state);
        res.put("connected", conn.trim());
        res.put("backlight", brightness);
        res.put("max_brightness", maxBrightness);
        res.put("graphical_session", hasGui ? gui.trim() : "none");
        res.put("has_vbetool", hasVbetool.trim().equals("no") ? false : true);
        res.put("note", hasGui
                ? "Hay una sesión gráfica activa."
                : "Servidor headless: sin sesión gráfica. La pantalla usa la consola de texto; "
                  + "el 'Encender/Apagar' controla el backlight/vbetool, que en este equipo integrado "
                  + "solo tiene efecto si hay una sesión gráfica activa.");
        return res;
    }

    public Map<String, Object> keyboardOff() throws IOException, InterruptedException {
        String out = execHostOutput("sh", "-c",
                "[ -L /sys/bus/serio/drivers/atkbd/serio0 ] || echo -n serio0 > /sys/bus/serio/drivers/atkbd/bind; "
                + "D=$(ls -d /sys/devices/platform/i8042/serio0/input/input* 2>/dev/null | head -1); "
                + "[ -n \"$D\" ] && [ -f \"$D/inhibited\" ] && echo 1 > \"$D/inhibited\"; "
                + "[ -n \"$D\" ] && [ \"$(cat \"$D/inhibited\" 2>/dev/null)\" = \"1\" ] && echo ok || echo error");
        return Map.of("status", out.contains("error") ? "error" : "ok", "enabled", false, "output", out);
    }

    public Map<String, Object> keyboardOn() throws IOException, InterruptedException {
        String out = execHostOutput("sh", "-c",
                "[ -L /sys/bus/serio/drivers/atkbd/serio0 ] || echo -n serio0 > /sys/bus/serio/drivers/atkbd/bind; "
                + "D=$(ls -d /sys/devices/platform/i8042/serio0/input/input* 2>/dev/null | head -1); "
                + "[ -n \"$D\" ] && [ -f \"$D/inhibited\" ] && echo 0 > \"$D/inhibited\"; "
                + "[ -n \"$D\" ] && [ \"$(cat \"$D/inhibited\" 2>/dev/null)\" = \"0\" ] && echo ok || echo error");
        return Map.of("status", out.contains("error") ? "error" : "ok", "enabled", true, "output", out);
    }

    public Map<String, Object> keyboardStatus() throws IOException, InterruptedException {
        String out = execHostOutput("sh", "-c",
                "D=$(ls -d /sys/devices/platform/i8042/serio0/input/input* 2>/dev/null | head -1); "
                + "if [ -n \"$D\" ] && [ -f \"$D/inhibited\" ] && [ \"$(cat \"$D/inhibited\" 2>/dev/null)\" = \"1\" ]; "
                + "then echo disabled; else echo enabled; fi");
        return Map.of("status", "ok", "enabled", "enabled".equals(out.trim()));
    }

    public Map<String, Object> reboot() throws IOException, InterruptedException {
        return execHost("reboot");
    }

    public Map<String, Object> shutdown() throws IOException, InterruptedException {
        return execHost("poweroff");
    }

    public Map<String, Object> schedule(String mode, int minutes) throws IOException, InterruptedException {
        String flag = "reboot".equalsIgnoreCase(mode) ? "-r" : "-h";
        String out = execHostOutput("shutdown", flag, "+" + minutes);
        boolean ok = out.isEmpty() || !out.toLowerCase().contains("error")
                || out.toLowerCase().contains("shutdown scheduled");
        return Map.of(
                "status", ok ? "ok" : "error",
                "mode", mode,
                "minutes", minutes,
                "output", out
        );
    }

    public Map<String, Object> cancel() throws IOException, InterruptedException {
        String out = execHostOutput("shutdown", "-c");
        boolean ok = out.isEmpty() || !out.toLowerCase().contains("error");
        return Map.of("status", ok ? "ok" : "error", "output", out);
    }

    public Map<String, Object> status() throws IOException, InterruptedException {
        String out = execHostOutput("sh", "-c", "cat /run/systemd/shutdown/scheduled 2>/dev/null");
        if (out.isEmpty()) {
            return Map.of("scheduled", false);
        }
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("scheduled", true);
        for (String line : out.split("\n")) {
            int i = line.indexOf('=');
            if (i > 0) {
                String k = line.substring(0, i);
                String v = line.substring(i + 1);
                if ("USEC".equals(k)) {
                    try {
                        long usec = Long.parseLong(v);
                        res.put("timestamp", usec);
                        res.put("when", Instant.ofEpochMilli(usec / 1000).toString());
                    } catch (NumberFormatException ignored) {
                    }
                } else {
                    res.put(k.toLowerCase(), v);
                }
            }
        }
        return res;
    }

    public Map<String, Object> aptUpdate() throws IOException, InterruptedException {
        execHostOutput("sh", "-c",
                "setsid sh -c \"echo '=== apt update ===' >> /tmp/dashboard_apt.log; "
                + "DEBIAN_FRONTEND=noninteractive apt-get update >> /tmp/dashboard_apt.log 2>&1; "
                + "echo '=== fin apt update ===' >> /tmp/dashboard_apt.log\" >/dev/null 2>&1 &");
        return Map.of("status", "ok", "running", true);
    }

    public Map<String, Object> aptUpgrade() throws IOException, InterruptedException {
        String hold = "docker-ce docker-ce-cli containerd.io docker-buildx-plugin "
                + "docker-compose-plugin docker-ce-rootless-extras "
                + "tailscale cloudflared linux-image-generic linux-generic "
                + "linux-image-7.0.0-30-generic linux-image-unsigned-7.0.0-14-generic";
        String script = "echo '=== apt upgrade ===' >> /tmp/dashboard_apt.log; "
                + "echo 'Excluidos: " + hold + "' >> /tmp/dashboard_apt.log; "
                + "apt-mark hold " + hold + " >> /tmp/dashboard_apt.log 2>&1; "
                + "DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get upgrade -y --no-install-recommends "
                + "-o Dpkg::Options::=\\\"--force-confdef\\\" -o Dpkg::Options::=\\\"--force-confold\\\" "
                + " >> /tmp/dashboard_apt.log 2>&1 || true; "
                + "apt-mark unhold " + hold + " >> /tmp/dashboard_apt.log 2>&1; "
                + "echo '=== fin apt upgrade ===' >> /tmp/dashboard_apt.log";
        execHostOutput("sh", "-c", "setsid sh -c \"" + script + "\" >/dev/null 2>&1 &");
        return Map.of("status", "ok", "running", true);
    }

    public Map<String, Object> aptStatus() throws IOException, InterruptedException {
        String running = execHostOutput("sh", "-c",
                "pgrep -f 'apt-get (update|upgrade)' >/dev/null && echo yes || echo no");
        String pending = execHostOutput("sh", "-c",
                "apt list --upgradable 2>/dev/null | grep -vc '^Listing'");
        String log = execHostOutput("sh", "-c", "tail -40 /tmp/dashboard_apt.log 2>/dev/null");
        return Map.of(
                "status", "ok",
                "running", "yes".equals(running.trim()),
                "pending", pending.trim(),
                "log", log
        );
    }

    private Map<String, Object> execHost(String... cmd) throws IOException, InterruptedException {
        String[] fullCmd = new String[NSENTER.length + cmd.length];
        System.arraycopy(NSENTER, 0, fullCmd, 0, NSENTER.length);
        System.arraycopy(cmd, 0, fullCmd, NSENTER.length, cmd.length);

        ProcessBuilder pb = new ProcessBuilder(fullCmd);
        Process process = pb.start();
        int exitCode = process.waitFor();

        String stdout = readStream(process.getInputStream());
        String stderr = readStream(process.getErrorStream());
        String output = stdout.isEmpty() ? stderr : stdout;

        return Map.of(
            "status", exitCode == 0 ? "ok" : "error",
            "exitCode", exitCode,
            "output", output
        );
    }

    private String execHostOutput(String... cmd) throws IOException, InterruptedException {
        String[] fullCmd = new String[NSENTER.length + cmd.length];
        System.arraycopy(NSENTER, 0, fullCmd, 0, NSENTER.length);
        System.arraycopy(cmd, 0, fullCmd, NSENTER.length, cmd.length);

        ProcessBuilder pb = new ProcessBuilder(fullCmd);
        Process process = pb.start();
        process.waitFor();

        String stdout = readStream(process.getInputStream());
        String stderr = readStream(process.getErrorStream());
        String output = stdout.isEmpty() ? stderr : stdout;
        return output.trim();
    }

    private String readStream(java.io.InputStream stream) throws IOException {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream))) {
            StringBuilder out = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) {
                if (out.length() > 0) out.append("\n");
                out.append(line);
            }
            return out.toString();
        }
    }
}