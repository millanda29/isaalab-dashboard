package com.isaalab.dashboard.system;

import org.springframework.stereotype.Service;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class SystemService {

    private static final String[] NSENTER = {"nsenter", "-t", "1", "-m", "-u", "-i", "-n", "-p", "--"};
    private static final Pattern PROC_NAME = Pattern.compile("\"([^\"]+)\"");

    public SystemInfo getInfo() throws IOException, InterruptedException {
        String script =
                "read -r _ u1 n1 s1 i1 w1 q1 sq1 st1 _ < /proc/stat; "
                + "sleep 0.15; "
                + "read -r _ u2 n2 s2 i2 w2 q2 sq2 st2 _ < /proc/stat; "
                + "t1=$((u1+n1+s1+i1+w1+q1+sq1+st1)); "
                + "t2=$((u2+n2+s2+i2+w2+q2+sq2+st2)); "
                + "dt=$((t2-t1)); di=$(( (i2+w2)-(i1+w1) )); "
                + "if [ \"$dt\" -gt 0 ]; then cpu=$(awk -v dt=\"$dt\" -v di=\"$di\" 'BEGIN{printf \"%.1f\", (dt-di)*100.0/dt}'); else cpu=0.0; fi; "
                + "mem=$(free -b | awk '/^Mem:/{print $2,$3,$7} /^Swap:/{print $2,$3}' | tr '\\n' ' '); "
                + "disk=$(df -B1 --output=size,used,avail / | awk 'NR==2{print $1,$2,$3}'); "
                + "load=$(awk '{print $1,$2,$3}' /proc/loadavg); "
                + "cores=$(nproc); "
                + "upt=$(uptime -p | sed 's/^up //'); "
                + "temp=$(for z in /sys/class/thermal/thermal_zone*/temp; do [ -r \"$z\" ] && cat \"$z\" && break; done 2>/dev/null); "
                + "echo \"CPU=$cpu\"; "
                + "echo \"MEM=$mem\"; "
                + "echo \"DISK=$disk\"; "
                + "echo \"LOAD=$load\"; "
                + "echo \"CORES=$cores\"; "
                + "echo \"UPTIME=$upt\"; "
                + "echo \"TEMP=${temp:-none}\"";

        String out = execHost("sh", "-c", script);
        Map<String, String> kv = new LinkedHashMap<>();
        for (String line : out.split("\n")) {
            int idx = line.indexOf('=');
            if (idx > 0) {
                kv.put(line.substring(0, idx).trim(), line.substring(idx + 1).trim());
            }
        }

        double cpu = parseDouble(kv.get("CPU"), 0.0);
        String[] memParts = kv.getOrDefault("MEM", "0 0 0 0 0").trim().split("\\s+");
        long memTotal = memParts.length > 0 ? parseLong(memParts[0], 0L) : 0L;
        long memUsed = memParts.length > 1 ? parseLong(memParts[1], 0L) : 0L;
        long memAvail = memParts.length > 2 ? parseLong(memParts[2], 0L) : Math.max(0L, memTotal - memUsed);
        long swapTotal = memParts.length > 3 ? parseLong(memParts[3], 0L) : 0L;
        long swapUsed = memParts.length > 4 ? parseLong(memParts[4], 0L) : 0L;

        String[] diskParts = kv.getOrDefault("DISK", "0 0 0").trim().split("\\s+");
        long diskTotal = diskParts.length > 0 ? parseLong(diskParts[0], 0L) : 0L;
        long diskUsed = diskParts.length > 1 ? parseLong(diskParts[1], 0L) : 0L;
        long diskAvail = diskParts.length > 2 ? parseLong(diskParts[2], 0L) : Math.max(0L, diskTotal - diskUsed);

        double memPercent = memTotal > 0 ? (memUsed * 100.0 / memTotal) : 0.0;
        double swapPercent = swapTotal > 0 ? (swapUsed * 100.0 / swapTotal) : 0.0;
        double diskPercent = diskTotal > 0 ? (diskUsed * 100.0 / diskTotal) : 0.0;

        String uptime = kv.getOrDefault("UPTIME", "—");
        String loadAvg = kv.getOrDefault("LOAD", "0.00 0.00 0.00");
        int cpuCores = (int) parseLong(kv.get("CORES"), 1L);

        double temperature = -1.0;
        String tempRaw = kv.getOrDefault("TEMP", "none");
        if (!"none".equals(tempRaw) && !tempRaw.isEmpty()) {
            double t = parseDouble(tempRaw, -1.0);
            temperature = t > 1000 ? t / 1000.0 : t;
        }

        return new SystemInfo(
                cpu, memPercent, memUsed, memTotal, memAvail,
                swapPercent, swapUsed, swapTotal,
                diskPercent, diskUsed, diskTotal, diskAvail,
                uptime, loadAvg, cpuCores, temperature
        );
    }

    public List<Map<String, String>> getPorts() throws IOException, InterruptedException {
        String out = execHost("sh", "-c", "ss -tulnp | tail -n +2");
        List<Map<String, String>> list = new ArrayList<>();
        for (String line : out.split("\n")) {
            String trimmed = line.trim();
            if (trimmed.isEmpty()) continue;
            String[] parts = trimmed.split("\\s+", 7);
            if (parts.length >= 5) {
                Map<String, String> p = new LinkedHashMap<>();
                p.put("proto", parts[0].toUpperCase());
                p.put("state", parts[1]);
                p.put("local", parts[4]);
                p.put("peer", parts.length > 5 ? parts[5] : "");
                String rawProc = parts.length > 6 ? parts[6] : "";
                String procName = extractProcessName(rawProc);
                p.put("process", procName.isEmpty() ? rawProc : procName);
                p.put("rawProcess", rawProc);
                list.add(p);
            }
        }
        return list;
    }

    private String extractProcessName(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        Matcher m = PROC_NAME.matcher(raw);
        List<String> names = new ArrayList<>();
        while (m.find()) {
            String n = m.group(1);
            if (!names.contains(n)) names.add(n);
        }
        return String.join(", ", names);
    }

    public List<Map<String, String>> getServices() throws IOException, InterruptedException {
        String out = execHost("sh", "-c", "systemctl list-units --type=service --all --no-pager --no-legend | head -150");
        List<Map<String, String>> list = new ArrayList<>();
        for (String line : out.split("\n")) {
            String cleaned = line.replaceFirst("^\\s*[●*]\\s*", "").trim();
            if (cleaned.isEmpty()) continue;
            String[] parts = cleaned.split("\\s+", 5);
            if (parts.length >= 4) {
                Map<String, String> s = new LinkedHashMap<>();
                s.put("name", parts[0]);
                s.put("load", parts[1]);
                s.put("active", parts[2]);
                s.put("sub", parts[3]);
                s.put("description", parts.length >= 5 ? parts[4] : "");
                list.add(s);
            }
        }
        return list;
    }

    public String getTailscaleIP() throws IOException, InterruptedException {
        String out = execHost("sh", "-c", "ip -4 addr show tailscale0 2>/dev/null | awk '/inet /{print $2}' | cut -d'/' -f1 | head -1");
        return out.isEmpty() ? "No detectado" : out;
    }

    public Map<String, Object> restartService(String name) throws IOException, InterruptedException {
        if (name == null || !name.matches("[a-zA-Z0-9@._-]+")) {
            return Map.of("status", "error", "service", String.valueOf(name), "message", "Nombre de servicio inválido");
        }
        int exit = execHostExit("systemctl", "restart", name);
        return Map.of("status", exit == 0 ? "ok" : "error", "service", name);
    }

    public Map<String, Object> getDetails() throws IOException, InterruptedException {
        String script =
                "echo \"HOSTNAME=$(hostname)\"; "
                + "echo \"KERNEL=$(uname -r)\"; "
                + "echo \"ARCH=$(uname -m)\"; "
                + "echo \"OS=$(. /etc/os-release 2>/dev/null && echo $PRETTY_NAME)\"; "
                + "echo \"UPTIME=$(uptime -p | sed 's/^up //')\"; "
                + "echo \"LOAD=$(awk '{print $1,$2,$3}' /proc/loadavg)\"; "
                + "echo \"CPUMODEL=$(grep -m1 'model name' /proc/cpuinfo | cut -d: -f2 | xargs)\"; "
                + "echo \"CORES=$(nproc)\"; "
                + "echo \"UPTIMESEC=$(awk '{print int($1)}' /proc/uptime)\"";

        String out = execHost("sh", "-c", script);
        Map<String, String> kv = new LinkedHashMap<>();
        for (String line : out.split("\n")) {
            int idx = line.indexOf('=');
            if (idx > 0) kv.put(line.substring(0, idx).trim(), line.substring(idx + 1).trim());
        }

        Map<String, Object> d = new LinkedHashMap<>();
        d.put("hostname", kv.getOrDefault("HOSTNAME", "—"));
        d.put("kernel", kv.getOrDefault("KERNEL", "—"));
        d.put("architecture", kv.getOrDefault("ARCH", "—"));
        d.put("os", kv.getOrDefault("OS", "Linux"));
        d.put("uptime", kv.getOrDefault("UPTIME", "—"));
        d.put("load", kv.getOrDefault("LOAD", "—"));
        d.put("cpuModel", kv.getOrDefault("CPUMODEL", "—"));
        d.put("cpuCores", kv.getOrDefault("CORES", "—"));
        d.put("uptimeSeconds", kv.getOrDefault("UPTIMESEC", "0"));
        return d;
    }

    public Map<String, String> getIp() throws IOException, InterruptedException {
        String out = execHost("sh", "-c",
                "echo \"LOCAL=$(hostname -I | awk '{print $1}')\"; "
                + "echo \"HOST=$(hostname)\"; "
                + "echo \"TS=$(ip -4 addr show tailscale0 2>/dev/null | awk '/inet /{print $2}' | cut -d'/' -f1 | head -1)\"");
        Map<String, String> kv = new LinkedHashMap<>();
        for (String line : out.split("\n")) {
            int idx = line.indexOf('=');
            if (idx > 0) kv.put(line.substring(0, idx).trim(), line.substring(idx + 1).trim());
        }
        return Map.of(
                "local", kv.getOrDefault("LOCAL", "unknown"),
                "hostname", kv.getOrDefault("HOST", ""),
                "tailscale", kv.getOrDefault("TS", "")
        );
    }

    private double parseDouble(String s, double fallback) {
        if (s == null || s.isEmpty()) return fallback;
        try {
            return Double.parseDouble(s.replace(",", "."));
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private long parseLong(String s, long fallback) {
        if (s == null || s.isEmpty()) return fallback;
        try {
            return Long.parseLong(s);
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private String execHost(String... cmd) throws IOException, InterruptedException {
        String[] fullCmd = new String[NSENTER.length + cmd.length];
        System.arraycopy(NSENTER, 0, fullCmd, 0, NSENTER.length);
        System.arraycopy(cmd, 0, fullCmd, NSENTER.length, cmd.length);

        ProcessBuilder pb = new ProcessBuilder(fullCmd);
        Process process = pb.start();

        StringBuilder out = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(process.getInputStream()))) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (out.length() > 0) out.append("\n");
                out.append(line);
            }
        }
        process.waitFor();
        return out.toString().trim();
    }

    private int execHostExit(String... cmd) throws IOException, InterruptedException {
        String[] fullCmd = new String[NSENTER.length + cmd.length];
        System.arraycopy(NSENTER, 0, fullCmd, 0, NSENTER.length);
        System.arraycopy(cmd, 0, fullCmd, NSENTER.length, cmd.length);

        ProcessBuilder pb = new ProcessBuilder(fullCmd);
        Process process = pb.start();
        return process.waitFor();
    }
}
