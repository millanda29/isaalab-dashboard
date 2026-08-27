package com.isaalab.dashboard.docker;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Service;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
public class DockerService {

    public List<ContainerInfo> getContainers() throws IOException {
        ProcessBuilder pb = new ProcessBuilder(
                "docker", "ps", "-a", "--format",
                "{{.ID}}|{{.Names}}|{{.Image}}|{{.Status}}|{{.Ports}}|{{.Label \"com.docker.compose.project\"}}|{{.CreatedAt}}"
        );
        Process process = pb.start();

        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(process.getInputStream()))) {

            List<ContainerInfo> containers = new ArrayList<>();
            String line;

            while ((line = reader.readLine()) != null) {
                String[] values = line.split("\\|", -1);
                if (values.length >= 7) {
                    String project = values[5].trim();
                    containers.add(new ContainerInfo(
                            values[0], values[1], values[2], values[3],
                            values.length >= 5 ? values[4] : "",
                            project.isEmpty() ? "" : project,
                            stateFromStatus(values[3]),
                            values[6]
                    ));
                }
            }

            return containers;
        }
    }

    public Map<String, Object> getGroupedContainers() throws IOException {
        List<ContainerInfo> containers = getContainers();

        Map<String, List<ContainerInfo>> groups = new LinkedHashMap<>();
        List<ContainerInfo> standalone = new ArrayList<>();
        for (ContainerInfo c : containers) {
            if (c.project() != null && !c.project().isEmpty()) {
                groups.computeIfAbsent(c.project(), k -> new ArrayList<>()).add(c);
            } else {
                standalone.add(c);
            }
        }

        List<Map<String, Object>> groupList = new ArrayList<>();
        for (Map.Entry<String, List<ContainerInfo>> e : groups.entrySet()) {
            Map<String, Object> g = new LinkedHashMap<>();
            g.put("project", e.getKey());
            g.put("containers", e.getValue());
            g.put("summary", summarize(e.getValue()));
            groupList.add(g);
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("groups", groupList);
        result.put("standalone", standalone);
        result.put("total", containers.size());
        result.put("running", containers.stream().filter(c -> "running".equals(c.state())).count());
        result.put("stopped", containers.size() - containers.stream().filter(c -> "running".equals(c.state())).count());
        return result;
    }

    private Map<String, Object> summarize(List<ContainerInfo> containers) {
        Map<String, Object> s = new LinkedHashMap<>();
        s.put("total", containers.size());
        s.put("running", containers.stream().filter(c -> "running".equals(c.state())).count());
        s.put("exited", containers.stream().filter(c -> "exited".equals(c.state())).count());
        s.put("paused", containers.stream().filter(c -> "paused".equals(c.state())).count());
        return s;
    }

    private String stateFromStatus(String status) {
        if (status.startsWith("Up")) return "running";
        if (status.startsWith("Exited")) return "exited";
        if (status.startsWith("Paused")) return "paused";
        if (status.startsWith("Restarting")) return "restarting";
        if (status.startsWith("Created")) return "created";
        if (status.startsWith("Dead")) return "dead";
        return status.split(" ")[0];
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> inspectContainer(String id) throws IOException, InterruptedException {
        String json = dockerJson("inspect", id);
        ObjectMapper mapper = new ObjectMapper();
        List<Map<String, Object>> result = mapper.readValue(json, List.class);
        if (!result.isEmpty()) {
            return result.get(0);
        }
        return Map.of();
    }

    public List<Map<String, String>> getNetworks() throws IOException {
        ProcessBuilder pb = new ProcessBuilder(
                "docker", "network", "ls", "--format", "{{.ID}}|{{.Name}}|{{.Driver}}|{{.Scope}}"
        );
        Process process = pb.start();

        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(process.getInputStream()))) {

            List<Map<String, String>> networks = new ArrayList<>();
            String line;
            while ((line = reader.readLine()) != null) {
                String[] v = line.split("\\|");
                if (v.length >= 4) {
                    Map<String, String> net = new LinkedHashMap<>();
                    net.put("id", v[0]);
                    net.put("name", v[1]);
                    net.put("driver", v[2]);
                    net.put("scope", v[3]);
                    networks.add(net);
                }
            }
            return networks;
        }
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> inspectNetwork(String id) throws IOException, InterruptedException {
        String json = dockerJson("network", "inspect", id);
        ObjectMapper mapper = new ObjectMapper();
        List<Map<String, Object>> result = mapper.readValue(json, List.class);
        if (!result.isEmpty()) {
            return result.get(0);
        }
        return Map.of();
    }

    public List<Map<String, String>> getImages() throws IOException {
        ProcessBuilder pb = new ProcessBuilder(
                "docker", "images", "--format", "{{.ID}}|{{.Repository}}|{{.Tag}}|{{.Size}}"
        );
        Process process = pb.start();

        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(process.getInputStream()))) {

            List<Map<String, String>> images = new ArrayList<>();
            String line;
            while ((line = reader.readLine()) != null) {
                String[] v = line.split("\\|");
                if (v.length >= 4) {
                    Map<String, String> img = new LinkedHashMap<>();
                    img.put("id", v[0]);
                    img.put("repository", v[1]);
                    img.put("tag", v[2]);
                    img.put("size", v[3]);
                    images.add(img);
                }
            }
            return images;
        }
    }

    private String dockerJson(String... cmd) throws IOException, InterruptedException {
        String[] fullCmd = new String[cmd.length + 1];
        fullCmd[0] = "docker";
        System.arraycopy(cmd, 0, fullCmd, 1, cmd.length);
        ProcessBuilder pb = new ProcessBuilder(fullCmd);
        Process process = pb.start();

        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(process.getInputStream()))) {

            StringBuilder json = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) {
                json.append(line);
            }
            return json.toString();
        }
    }
}