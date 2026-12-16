package com.isaalab.dashboard.system;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Service;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.util.*;

@Service
public class OpsService {

    private static final String[] NSENTER = {"nsenter", "-t", "1", "-m", "-u", "-i", "-n", "-p", "--"};
    private final ObjectMapper mapper = new ObjectMapper();

    private long prevRxBytes = -1;
    private long prevTxBytes = -1;
    private long prevNetTimeMs = 0;

    public Map<String, Object> getNetworkOverview() throws IOException, InterruptedException {
        String script =
                "awk -F'[: ]+' 'NR>2 && $2!=\"lo\" && $2 !~ /^veth/ && $2 !~ /^br-/ && $2!=\"docker0\" {rx+=$3; tx+=$11; print $2\"|\"$3\"|\"$11} END{print \"TOTAL|\"rx\"|\"tx\"}' /proc/net/dev; "
                + "echo '---IFACES---'; "
                + "ip -brief addr show | grep -Ev '^(veth|br-|lo)'";

        String out = execHost("sh", "-c", script);
        String[] sections = out.split("---IFACES---");
        String devPart = sections.length > 0 ? sections[0].trim() : "";
        String ifacePart = sections.length > 1 ? sections[1].trim() : "";

        long totalRx = 0, totalTx = 0;
        List<Map<String, Object>> counters = new ArrayList<>();
        for (String line : devPart.split("\n")) {
            String[] p = line.trim().split("\\|");
            if (p.length == 3) {
                long rx = parseLong(p[1]);
                long tx = parseLong(p[2]);
                if ("TOTAL".equals(p[0])) {
                    totalRx = rx;
                    totalTx = tx;
                } else {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("iface", p[0]);
                    m.put("rxBytes", rx);
                    m.put("txBytes", tx);
                    counters.add(m);
                }
            }
        }

        long now = System.currentTimeMillis();
        double rxKbps = 0.0, txKbps = 0.0;
        if (prevNetTimeMs > 0 && now > prevNetTimeMs && totalRx >= prevRxBytes && totalTx >= prevTxBytes) {
            double dtSec = (now - prevNetTimeMs) / 1000.0;
            rxKbps = ((totalRx - prevRxBytes) / 1024.0) / dtSec;
            txKbps = ((totalTx - prevTxBytes) / 1024.0) / dtSec;
        }
        prevRxBytes = totalRx;
        prevTxBytes = totalTx;
        prevNetTimeMs = now;

        List<Map<String, String>> interfaces = new ArrayList<>();
        for (String line : ifacePart.split("\n")) {
            String t = line.trim();
            if (t.isEmpty()) continue;
            String[] p = t.split("\\s+", 3);
            Map<String, String> m = new LinkedHashMap<>();
            m.put("name", p[0]);
            m.put("state", p.length > 1 ? p[1] : "UNKNOWN");
            m.put("addrs", p.length > 2 ? p[2] : "");
            interfaces.add(m);
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("rxKbps", Math.round(rxKbps * 10.0) / 10.0);
        result.put("txKbps", Math.round(txKbps * 10.0) / 10.0);
        result.put("totalRxBytes", totalRx);
        result.put("totalTxBytes", totalTx);
        result.put("counters", counters);
        result.put("interfaces", interfaces);
        result.put("tailscale", getTailscalePeers());
        return result;
    }

    private Map<String, Object> getTailscalePeers() {
        Map<String, Object> ts = new LinkedHashMap<>();
        try {
            String json = execHost("tailscale", "status", "--json");
            if (json.isEmpty() || !json.startsWith("{")) {
                ts.put("available", false);
                ts.put("peers", List.of());
                return ts;
            }
            JsonNode root = mapper.readTree(json);
            ts.put("available", true);
            ts.put("backendState", root.path("BackendState").asText("Unknown"));
            JsonNode self = root.path("Self");
            ts.put("selfName", self.path("HostName").asText(""));
            ts.put("selfIp", self.path("TailscaleIPs").isArray() && self.path("TailscaleIPs").size() > 0
                    ? self.path("TailscaleIPs").get(0).asText("") : "");

            List<Map<String, Object>> peers = new ArrayList<>();
            JsonNode peerMap = root.path("Peer");
            if (peerMap.isObject()) {
                Iterator<Map.Entry<String, JsonNode>> fields = peerMap.fields();
                while (fields.hasNext()) {
                    JsonNode p = fields.next().getValue();
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("hostname", p.path("HostName").asText(""));
                    item.put("dnsName", p.path("DNSName").asText(""));
                    item.put("os", p.path("OS").asText(""));
                    item.put("online", p.path("Online").asBoolean(false));
                    item.put("active", p.path("Active").asBoolean(false));
                    item.put("ip", p.path("TailscaleIPs").isArray() && p.path("TailscaleIPs").size() > 0
                            ? p.path("TailscaleIPs").get(0).asText("") : "");
                    item.put("relay", p.path("Relay").asText(""));
                    item.put("curAddr", p.path("CurAddr").asText(""));
                    item.put("rxBytes", p.path("RxBytes").asLong(0));
                    item.put("txBytes", p.path("TxBytes").asLong(0));
                    item.put("lastSeen", p.path("LastSeen").asText(""));
                    peers.add(item);
                }
            }
            peers.sort((a, b) -> Boolean.compare((Boolean) b.get("online"), (Boolean) a.get("online")));
            ts.put("peers", peers);
        } catch (Exception e) {
            ts.put("available", false);
            ts.put("peers", List.of());
        }
        return ts;
    }

    public List<Map<String, Object>> getServicesHealth() throws IOException, InterruptedException {
        String script =
                "probe() { "
                + "  name=\"$1\"; url=\"$2\"; domain=\"$3\"; icon=\"$4\"; cat=\"$5\"; "
                + "  res=$(curl -s -o /dev/null -w '%{http_code}|%{time_total}' --max-time 2 \"$url\" 2>/dev/null || echo '000|0'); "
                + "  echo \"$name|$domain|$icon|$cat|$res\"; "
                + "}; "
                + "probe 'Nginx Proxy Manager' 'http://127.0.0.1:8181/api/' 'https://nginx.isaalab.home' 'shield' 'Infra'; "
                + "probe 'Technitium DNS' 'http://127.0.0.1:5380/' 'https://dns.isaalab.home' 'globe' 'Infra'; "
                + "probe 'Vaultwarden' 'http://127.0.0.1:8222/alive' 'https://pswd.isaalab.home' 'key-round' 'Seguridad'; "
                + "probe 'ScoutAsset' 'http://127.0.0.1:8880/' 'https://scoutlm.reydefrancia.com' 'package' 'App'; "
                + "probe 'Sistema Unificado' 'http://127.0.0.1:8085/' 'https://webfing.reydefrancia.com' 'building-2' 'App'; "
                + "probe 'Psicopedagogía' 'http://127.0.0.1:8082/' 'http://127.0.0.1:8082' 'heart-handshake' 'App'";

        String out = execHost("sh", "-c", script);
        List<Map<String, Object>> list = new ArrayList<>();
        for (String line : out.split("\n")) {
            String[] p = line.trim().split("\\|");
            if (p.length >= 6) {
                int code = (int) parseLong(p[4]);
                double timeSec = parseDouble(p[5]);
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("name", p[0]);
                item.put("url", p[1]);
                item.put("icon", p[2]);
                item.put("category", p[3]);
                item.put("httpCode", code);
                item.put("up", code >= 200 && code < 400);
                item.put("latencyMs", Math.round(timeSec * 1000.0));
                list.add(item);
            }
        }
        return list;
    }

    public Map<String, Object> getBackupsStatus() throws IOException, InterruptedException {
        String script =
                "DIR=/home/millanda29/backups/infra; "
                + "echo '---FILES---'; "
                + "if [ -d \"$DIR\" ]; then "
                + "  find \"$DIR\" -maxdepth 1 -type f \\( -name '*.gz' -o -name '*.tar*' -o -name '*.sql' \\) -printf '%f|%s|%TY-%Tm-%Td %TH:%TM\\n' | sort -r; "
                + "fi; "
                + "echo '---LOG---'; "
                + "tail -n 30 \"$DIR/backup.log\" 2>/dev/null || echo 'Sin registros todavía'; "
                + "echo '---TIMER---'; "
                + "su - millanda29 -c 'XDG_RUNTIME_DIR=/run/user/1000 systemctl --user list-timers isaalab-backup.timer --no-pager --no-legend' 2>/dev/null || echo 'Timer diario 03:30'; "
                + "echo '---TOTAL---'; "
                + "du -sh \"$DIR\" 2>/dev/null | awk '{print $1}' || echo '0B'";

        String out = execHost("sh", "-c", script);
        String filesRaw = extractSection(out, "---FILES---", "---LOG---");
        String logRaw = extractSection(out, "---LOG---", "---TIMER---");
        String timerRaw = extractSection(out, "---TIMER---", "---TOTAL---");
        String totalSize = extractSection(out, "---TOTAL---", null);

        List<Map<String, Object>> files = new ArrayList<>();
        for (String line : filesRaw.split("\n")) {
            String[] p = line.trim().split("\\|");
            if (p.length == 3) {
                Map<String, Object> f = new LinkedHashMap<>();
                f.put("name", p[0]);
                f.put("sizeBytes", parseLong(p[1]));
                f.put("date", p[2]);
                f.put("type", p[0].startsWith("mariadb") ? "MariaDB" : p[0].startsWith("vaultwarden") ? "Vaultwarden" : "Otro");
                files.add(f);
            }
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("files", files);
        res.put("count", files.size());
        res.put("totalSize", totalSize.isEmpty() ? "0B" : totalSize);
        res.put("timer", timerRaw.isEmpty() ? "Diario 03:30 (retención 7 días)" : timerRaw);
        res.put("log", logRaw);
        return res;
    }

    public Map<String, Object> runBackupNow() throws IOException, InterruptedException {
        String out = execHost("sh", "-c",
                "if [ -x /home/millanda29/backups/backup-infra.sh ]; then "
                + "su - millanda29 -c '/home/millanda29/backups/backup-infra.sh' 2>&1 && echo 'BACKUP_OK'; "
                + "else echo 'SCRIPT_NOT_FOUND'; fi");
        boolean ok = out.contains("BACKUP_OK");
        return Map.of("status", ok ? "ok" : "error", "output", out);
    }

    public Map<String, Object> getJournalLogs(String unit, String priority, int lines) throws IOException, InterruptedException {
        int safeLines = Math.max(20, Math.min(lines, 500));
        List<String> cmd = new ArrayList<>(List.of("journalctl", "--no-pager", "-n", String.valueOf(safeLines), "-o", "short-iso"));
        if (unit != null && !unit.isEmpty() && !"all".equalsIgnoreCase(unit) && unit.matches("[a-zA-Z0-9@._-]+")) {
            cmd.add("-u");
            cmd.add(unit);
        }
        if (priority != null && !priority.isEmpty() && !"all".equalsIgnoreCase(priority) && priority.matches("[0-7]|emerg|alert|crit|err|warning|notice|info|debug")) {
            cmd.add("-p");
            cmd.add(priority);
        }
        String out = execHost(cmd.toArray(new String[0]));
        List<String> logLines = out.isEmpty() ? List.of() : Arrays.asList(out.split("\n"));
        return Map.of("unit", unit == null ? "all" : unit, "priority", priority == null ? "all" : priority, "lines", logLines);
    }

    public Map<String, Object> getSecurityOverview() throws IOException, InterruptedException {
        String script =
                "echo '---UFW---'; "
                + "ufw status numbered 2>/dev/null || echo 'UFW no disponible'; "
                + "echo '---WHO---'; "
                + "who 2>/dev/null; "
                + "echo '---LAST---'; "
                + "last -n 10 -w 2>/dev/null | head -n 10; "
                + "echo '---SSHFAIL---'; "
                + "journalctl -u ssh -u sshd --since '24 hours ago' --no-pager 2>/dev/null | grep -iE 'Failed password|Invalid user|Accepted publickey|Accepted password' | tail -n 15; "
                + "echo '---REBOOT---'; "
                + "[ -f /var/run/reboot-required ] && echo 'yes' || echo 'no'; "
                + "echo '---FAILEDUNITS---'; "
                + "systemctl --failed --no-pager --no-legend 2>/dev/null | wc -l";

        String out = execHost("sh", "-c", script);
        String ufwRaw = extractSection(out, "---UFW---", "---WHO---");
        String whoRaw = extractSection(out, "---WHO---", "---LAST---");
        String lastRaw = extractSection(out, "---LAST---", "---SSHFAIL---");
        String sshEventsRaw = extractSection(out, "---SSHFAIL---", "---REBOOT---");
        String rebootRaw = extractSection(out, "---REBOOT---", "---FAILEDUNITS---");
        String failedUnitsRaw = extractSection(out, "---FAILEDUNITS---", null);

        boolean ufwActive = ufwRaw.toLowerCase().contains("status: active");
        List<String> ufwRules = new ArrayList<>();
        for (String line : ufwRaw.split("\n")) {
            if (line.trim().startsWith("[")) ufwRules.add(line.trim());
        }

        List<String> activeSessions = whoRaw.isEmpty() ? List.of() : Arrays.asList(whoRaw.split("\n"));
        List<String> recentLogins = lastRaw.isEmpty() ? List.of() : Arrays.asList(lastRaw.split("\n"));
        List<String> sshEvents = sshEventsRaw.isEmpty() ? List.of() : Arrays.asList(sshEventsRaw.split("\n"));

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("ufwActive", ufwActive);
        res.put("ufwRules", ufwRules);
        res.put("activeSessions", activeSessions);
        res.put("recentLogins", recentLogins);
        res.put("sshEvents", sshEvents);
        res.put("rebootRequired", "yes".equalsIgnoreCase(rebootRaw.trim()));
        res.put("failedUnits", (int) parseLong(failedUnitsRaw.trim()));
        return res;
    }

    public Map<String, Object> getStorageOverview() throws IOException, InterruptedException {
        String script =
                "echo '---DF---'; "
                + "df -B1 -x tmpfs -x devtmpfs -x squashfs -x overlay --output=source,target,size,used,avail,pcent 2>/dev/null | tail -n +2; "
                + "echo '---DIRS---'; "
                + "du -sb /home/millanda29/infraestructura/* /home/millanda29/backups 2>/dev/null | sort -rn | head -n 12";

        String out = execHost("sh", "-c", script);
        String dfRaw = extractSection(out, "---DF---", "---DIRS---");
        String dirsRaw = extractSection(out, "---DIRS---", null);

        List<Map<String, Object>> mounts = new ArrayList<>();
        for (String line : dfRaw.split("\n")) {
            String[] p = line.trim().split("\\s+");
            if (p.length >= 6) {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("source", p[0]);
                m.put("target", p[1]);
                m.put("size", parseLong(p[2]));
                m.put("used", parseLong(p[3]));
                m.put("avail", parseLong(p[4]));
                m.put("percent", p[5]);
                mounts.add(m);
            }
        }

        List<Map<String, Object>> folders = new ArrayList<>();
        for (String line : dirsRaw.split("\n")) {
            String[] p = line.trim().split("\\s+", 2);
            if (p.length == 2) {
                Map<String, Object> f = new LinkedHashMap<>();
                f.put("bytes", parseLong(p[0]));
                f.put("path", p[1].replace("/home/millanda29/", "~/"));
                folders.add(f);
            }
        }

        return Map.of("mounts", mounts, "folders", folders);
    }

    private String extractSection(String text, String startMarker, String endMarker) {
        int s = text.indexOf(startMarker);
        if (s < 0) return "";
        s += startMarker.length();
        int e = (endMarker == null) ? text.length() : text.indexOf(endMarker, s);
        if (e < 0) e = text.length();
        return text.substring(s, e).trim();
    }

    private long parseLong(String s) {
        try { return Long.parseLong(s.trim()); } catch (Exception e) { return 0L; }
    }

    private double parseDouble(String s) {
        try { return Double.parseDouble(s.trim().replace(",", ".")); } catch (Exception e) { return 0.0; }
    }

    private String execHost(String... cmd) throws IOException, InterruptedException {
        String[] fullCmd = new String[NSENTER.length + cmd.length];
        System.arraycopy(NSENTER, 0, fullCmd, 0, NSENTER.length);
        System.arraycopy(cmd, 0, fullCmd, NSENTER.length, cmd.length);

        ProcessBuilder pb = new ProcessBuilder(fullCmd);
        Process process = pb.start();

        StringBuilder out = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(process.getInputStream()))) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (out.length() > 0) out.append("\n");
                out.append(line);
            }
        }
        process.waitFor();
        return out.toString().trim();
    }
}
