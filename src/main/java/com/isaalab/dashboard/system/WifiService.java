package com.isaalab.dashboard.system;

import org.springframework.stereotype.Service;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
public class WifiService {

    private static final String[] NSENTER = {"nsenter", "-t", "1", "-m", "-u", "-i", "-n", "-p", "--"};
    private static final String WPA_DIR = "/etc/wpa_supplicant";
    private static final String CTRL_DIR = "/run/wpa_supplicant";
    private static final String DEFAULT_IFACE = "wlan0";

    public Map<String, Object> status() throws IOException, InterruptedException {
        String iface = findWifiInterface();
        ensureWpaSupplicant(iface);
        boolean enabled = isInterfaceUp(iface);

        Map<String, String> st = parseKeyValues(execHostOutput("wpa_cli", "-i", iface, "status"));
        boolean connected = "COMPLETED".equals(st.get("wpa_state"));

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("enabled", enabled);
        res.put("device", iface);
        res.put("connected", connected);
        res.put("ssid", connected ? st.getOrDefault("ssid", "") : "");
        res.put("ip", connected ? st.getOrDefault("ip_address", "") : "");
        return res;
    }

    public Map<String, Object> setEnabled(boolean enable) throws IOException, InterruptedException {
        String iface = findWifiInterface();
        if (enable) {
            execHostOutput("ip", "link", "set", iface, "up");
            Thread.sleep(800);
            ensureWpaSupplicant(iface);
        } else {
            execHostOutput("wpa_cli", "-i", iface, "disconnect");
            execHostOutput("ip", "link", "set", iface, "down");
        }
        return Map.of("status", "ok", "enabled", enable, "device", iface);
    }

    public List<Map<String, Object>> scan() throws IOException, InterruptedException {
        String iface = findWifiInterface();
        ensureWpaSupplicant(iface);
        execHostOutput("ip", "link", "set", iface, "up");
        execHostOutput("wpa_cli", "-i", iface, "scan");
        Thread.sleep(3000);

        String out = execHostOutput("wpa_cli", "-i", iface, "scan_results");
        Map<String, Map<String, Object>> uniq = new LinkedHashMap<>();
        String[] lines = out.split("\n");
        for (int i = 1; i < lines.length; i++) {
            String[] p = lines[i].trim().split("\\s+", 5);
            if (p.length >= 5 && !p[4].isEmpty()) {
                String ssid = p[4];
                if (!uniq.containsKey(ssid)) {
                    Map<String, Object> net = new LinkedHashMap<>();
                    net.put("ssid", ssid);
                    net.put("bssid", p[0]);
                    net.put("freq", p[1]);
                    net.put("channel", channelFromFreq(p[1]));
                    net.put("signal", signalPercent(p[2]));
                    net.put("signalDbm", p[2]);
                    net.put("security", securityLabel(p[3]));
                    net.put("connected", false);
                    uniq.put(ssid, net);
                }
            }
        }
        return new ArrayList<>(uniq.values());
    }

    public Map<String, Object> connect(String ssid, String password) throws IOException, InterruptedException {
        String iface = findWifiInterface();
        ensureWpaSupplicant(iface);

        execHostOutput("ip", "link", "set", iface, "up");
        execHostOutput("wpa_cli", "-i", iface, "disconnect");

        String netId = execHostOutput("wpa_cli", "-i", iface, "add_network").trim();
        if (!netId.matches("\\d+")) {
            return Map.of("status", "error", "ssid", ssid, "output", netId);
        }

        String qssid = escapeQuotes(ssid);
        execHostOutput("wpa_cli", "-i", iface, "set_network", netId, "ssid", "\"" + qssid + "\"");
        if (password != null && !password.isEmpty()) {
            execHostOutput("wpa_cli", "-i", iface, "set_network", netId, "psk", "\"" + escapeQuotes(password) + "\"");
            execHostOutput("wpa_cli", "-i", iface, "set_network", netId, "key_mgmt", "WPA-PSK");
        } else {
            execHostOutput("wpa_cli", "-i", iface, "set_network", netId, "key_mgmt", "NONE");
        }
        execHostOutput("wpa_cli", "-i", iface, "set_network", netId, "scan_ssid", "1");
        execHostOutput("wpa_cli", "-i", iface, "enable_network", netId);
        execHostOutput("wpa_cli", "-i", iface, "select_network", netId);
        execHostOutput("wpa_cli", "-i", iface, "save_config");

        Thread.sleep(4000);
        Map<String, String> st = parseKeyValues(execHostOutput("wpa_cli", "-i", iface, "status"));
        boolean connected = "COMPLETED".equals(st.get("wpa_state"));
        if (connected) {
            execHostOutput("sh", "-c", "dhcpcd -4 " + iface + " >/dev/null 2>&1");
            Thread.sleep(2000);
            st = parseKeyValues(execHostOutput("wpa_cli", "-i", iface, "status"));
        }
        return Map.of(
                "status", connected ? "ok" : "error",
                "ssid", ssid,
                "output", String.join(" ", st.entrySet().stream()
                        .map(e -> e.getKey() + "=" + e.getValue()).toArray(String[]::new))
        );
    }

    public Map<String, Object> disconnect() throws IOException, InterruptedException {
        String iface = findWifiInterface();
        execHostOutput("wpa_cli", "-i", iface, "disconnect");
        execHostOutput("sh", "-c", "dhcpcd -4 -k " + iface + " >/dev/null 2>&1");
        return Map.of("status", "ok", "device", iface);
    }

    public List<Map<String, String>> connections() throws IOException, InterruptedException {
        String iface = findWifiInterface();
        String out = execHostOutput("wpa_cli", "-i", iface, "list_networks");
        List<Map<String, String>> list = new ArrayList<>();
        String[] lines = out.split("\n");
        for (int i = 1; i < lines.length; i++) {
            String[] p = lines[i].trim().split("\\s+", 4);
            if (p.length >= 2) {
                Map<String, String> c = new LinkedHashMap<>();
                c.put("name", p[1]);
                c.put("id", p[0]);
                c.put("flags", p.length >= 4 ? p[3] : "");
                list.add(c);
            }
        }
        return list;
    }

    public Map<String, Object> forget(String ssid) throws IOException, InterruptedException {
        String iface = findWifiInterface();
        String out = execHostOutput("wpa_cli", "-i", iface, "list_networks");
        String targetId = null;
        String[] lines = out.split("\n");
        for (int i = 1; i < lines.length; i++) {
            String[] p = lines[i].trim().split("\\s+", 4);
            if (p.length >= 2 && p[1].equals(ssid)) {
                targetId = p[0];
                break;
            }
        }
        if (targetId == null) {
            return Map.of("status", "error", "name", ssid, "output", "Red no encontrada");
        }
        execHostOutput("wpa_cli", "-i", iface, "remove_network", targetId);
        execHostOutput("wpa_cli", "-i", iface, "save_config");
        return Map.of("status", "ok", "name", ssid);
    }

    private String findWifiInterface() throws IOException, InterruptedException {
        String out = execHostOutput("sh", "-c",
                "for i in /sys/class/net/*; do [ -d \"$i/wireless\" ] && echo \"$(basename $i)\"; done");
        if (out.isEmpty()) return DEFAULT_IFACE;
        return out.split("\n")[0];
    }

    private boolean isInterfaceUp(String iface) throws IOException, InterruptedException {
        String out = execHostOutput("ip", "-br", "link", "show", iface);
        return out.contains("UP");
    }

    private void ensureWpaSupplicant(String iface) throws IOException, InterruptedException {
        String status = execHostOutput("wpa_cli", "-i", iface, "status");
        if (status.contains("wpa_state=")) return;

        String conf = WPA_DIR + "/wpa_supplicant-" + iface + ".conf";
        execHostOutput("sh", "-c", "mkdir -p " + WPA_DIR
                + " && [ -f " + conf + " ] || printf 'ctrl_interface=DIR=" + CTRL_DIR
                + "\\nupdate_config=1\\nap_scan=1\\n' > " + conf
                + "; grep -q '^ctrl_interface=' " + conf + " || sed -i '1i ctrl_interface=DIR=" + CTRL_DIR + "' " + conf
                + "; grep -q '^update_config=1' " + conf + " || sed -i '2i update_config=1' " + conf);

        String pkillPattern = "wpa_supplicant.*-i [" + iface.charAt(0) + "]" + iface.substring(1);
        execHostOutput("sh", "-c", "rm -f " + CTRL_DIR + "/" + iface
                + "; pkill -f '" + pkillPattern + "' 2>/dev/null");
        Thread.sleep(500);

        execHostOutput("sh", "-c", "wpa_supplicant -B -i " + iface + " -c " + conf
                + " -D nl80211 -C " + CTRL_DIR + " >/dev/null 2>&1");
        Thread.sleep(1500);
    }

    private String securityLabel(String flags) {
        if (flags == null || flags.isEmpty()) return "Abierta";
        if (flags.contains("WPA2")) return "WPA2";
        if (flags.contains("WPA3")) return "WPA3";
        if (flags.contains("WPA")) return "WPA";
        if (flags.contains("WEP")) return "WEP";
        return "Abierta";
    }

    private String signalPercent(String dbm) {
        int d;
        try {
            d = Integer.parseInt(dbm);
        } catch (NumberFormatException e) {
            return "0";
        }
        int pct = d >= -50 ? 100 : d <= -90 ? 0 : (d + 90) * 100 / 40;
        return String.valueOf(Math.max(0, Math.min(100, pct)));
    }

    private int channelFromFreq(String freq) {
        int f;
        try {
            f = Integer.parseInt(freq);
        } catch (NumberFormatException e) {
            return 0;
        }
        if (f == 2484) return 14;
        if (f >= 2412 && f <= 2484) return (f - 2407) / 5;
        if (f >= 5180 && f <= 5825) return (f - 5000) / 5;
        return 0;
    }

    private Map<String, String> parseKeyValues(String out) {
        Map<String, String> map = new LinkedHashMap<>();
        for (String line : out.split("\n")) {
            int i = line.indexOf('=');
            if (i > 0) {
                map.put(line.substring(0, i), line.substring(i + 1));
            }
        }
        return map;
    }

    private String escapeQuotes(String s) {
        return s.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    private String execHostOutput(String... cmd) throws IOException, InterruptedException {
        String[] fullCmd = new String[NSENTER.length + cmd.length];
        System.arraycopy(NSENTER, 0, fullCmd, 0, NSENTER.length);
        System.arraycopy(cmd, 0, fullCmd, NSENTER.length, cmd.length);

        ProcessBuilder pb = new ProcessBuilder(fullCmd);
        Process process = pb.start();
        int exit = process.waitFor();

        StringBuilder out = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(process.getInputStream()))) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (out.length() > 0) out.append("\n");
                out.append(line);
            }
        }
        StringBuilder err = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(process.getErrorStream()))) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (err.length() > 0) err.append("\n");
                err.append(line);
            }
        }
        if (exit != 0 && err.length() > 0) {
            if (out.length() > 0) out.append("\n");
            out.append(err);
        }
        return out.toString().trim();
    }
}