package com.isaalab.dashboard.system;

import org.springframework.stereotype.Service;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.util.*;

@Service
public class ProcessService {

    private static final String[] NSENTER = {"nsenter", "-t", "1", "-m", "-u", "-i", "-n", "-p", "--"};

    public List<Map<String, String>> getProcesses(String sort) throws IOException, InterruptedException {
        String sortKey = "mem".equalsIgnoreCase(sort) ? "-%mem" : "-%cpu";
        String out = execHost("sh", "-c", "ps aux --sort=" + sortKey + " --no-headers | head -80");
        List<Map<String, String>> list = new ArrayList<>();

        for (String line : out.split("\n")) {
            String trimmed = line.trim();
            if (trimmed.isEmpty()) continue;
            String[] parts = trimmed.split("\\s+", 11);
            if (parts.length >= 11) {
                Map<String, String> p = new LinkedHashMap<>();
                p.put("user", parts[0]);
                p.put("pid", parts[1]);
                p.put("cpu", parts[2]);
                p.put("mem", parts[3]);
                p.put("vsz", parts[4]);
                p.put("rss", parts[5]);
                p.put("tty", parts[6]);
                p.put("stat", parts[7]);
                p.put("start", parts[8]);
                p.put("time", parts[9]);
                p.put("command", parts[10]);
                list.add(p);
            }
        }
        return list;
    }

    public Map<String, Object> killProcess(String pid) throws IOException, InterruptedException {
        if (pid == null || !pid.matches("\\d+")) {
            return Map.of("status", "error", "pid", String.valueOf(pid), "message", "PID inválido");
        }
        String out = execHost("kill", pid);
        boolean ok = out.isEmpty();
        return Map.of("status", ok ? "ok" : "error", "pid", pid);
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
}
