package com.isaalab.dashboard.docker;

import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/docker")
@RequiredArgsConstructor
public class DockerController {

    private final DockerService dockerService;
    private final DockerStatsService dockerStatsService;
    private final DockerLogsService dockerLogsService;

    @GetMapping("/containers")
    public ResponseEntity<?> containers() {
        try {
            return ResponseEntity.ok(dockerService.getContainers());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", "Error al obtener contenedores: " + e.getMessage()));
        }
    }

    @GetMapping("/containers/grouped")
    public ResponseEntity<?> groupedContainers() {
        try {
            return ResponseEntity.ok(dockerService.getGroupedContainers());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", "Error al obtener contenedores agrupados: " + e.getMessage()));
        }
    }

    @GetMapping("/stats")
    public ResponseEntity<?> stats() {
        try {
            return ResponseEntity.ok(dockerStatsService.getStats());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", "Error al obtener stats: " + e.getMessage()));
        }
    }

    @GetMapping("/logs/{id}")
    public ResponseEntity<?> logs(@PathVariable String id,
                                  @RequestParam(defaultValue = "100") int tail) {
        try {
            return ResponseEntity.ok(dockerLogsService.getLogs(id, tail));
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", "Error al obtener logs: " + e.getMessage()));
        }
    }

    @PostMapping("/restart/{id}")
    public ResponseEntity<?> restart(@PathVariable String id) {
        return execDockerCommand("restart", id);
    }

    @PostMapping("/start/{id}")
    public ResponseEntity<?> start(@PathVariable String id) {
        return execDockerCommand("start", id);
    }

    @PostMapping("/stop/{id}")
    public ResponseEntity<?> stop(@PathVariable String id) {
        return execDockerCommand("stop", id);
    }

    @PostMapping("/pause/{id}")
    public ResponseEntity<?> pause(@PathVariable String id) {
        return execDockerCommand("pause", id);
    }

    @PostMapping("/unpause/{id}")
    public ResponseEntity<?> unpause(@PathVariable String id) {
        return execDockerCommand("unpause", id);
    }

    @PostMapping("/remove/{id}")
    public ResponseEntity<?> remove(@PathVariable String id,
                                    @RequestParam(defaultValue = "false") boolean force) {
        List<String> args = new ArrayList<>(Arrays.asList("rm"));
        if (force) args.add("-f");
        args.add(id);
        return execDockerCommand(args);
    }

    @PostMapping("/prune")
    public ResponseEntity<?> prune() {
        return execDockerCommand(Arrays.asList("container", "prune", "-f"));
    }

    @PostMapping("/prune/images")
    public ResponseEntity<?> pruneImages() {
        return execDockerCommand(Arrays.asList("image", "prune", "-f"));
    }

    @PostMapping("/prune/builder")
    public ResponseEntity<?> pruneBuilder() {
        return execDockerCommand(Arrays.asList("builder", "prune", "-f"));
    }

    @GetMapping("/disk")
    public ResponseEntity<?> diskUsage() {
        try {
            return ResponseEntity.ok(dockerService.getDiskUsage());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", "Error al obtener uso de disco Docker: " + e.getMessage()));
        }
    }

    @PostMapping("/images/remove/{id}")
    public ResponseEntity<?> removeImage(@PathVariable String id) {
        return execDockerCommand(Arrays.asList("rmi", id));
    }

    @PostMapping("/batch")
    public ResponseEntity<?> batch(@RequestBody Map<String, Object> body) {
        try {
            String action = (String) body.get("action");
            @SuppressWarnings("unchecked")
            List<String> ids = (List<String>) body.get("ids");
            if (action == null || ids == null || ids.isEmpty()) {
                return ResponseEntity.badRequest().body(Map.of("error", "action e ids requeridos"));
            }
            List<String> cmd = new ArrayList<>(List.of(action));
            cmd.addAll(ids);
            return execDockerCommand(cmd);
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/exec/{id}")
    public ResponseEntity<?> exec(@PathVariable String id,
                                  @RequestBody Map<String, String> body) {
        try {
            String command = body.get("command");
            if (command == null || command.trim().isEmpty()) {
                return ResponseEntity.badRequest().body(Map.of("error", "comando requerido"));
            }
            List<String> cmd = new ArrayList<>(Arrays.asList(
                    "exec", id, "sh", "-c", command
            ));
            return execDockerCommand(cmd);
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/inspect/{id}")
    public ResponseEntity<?> inspect(@PathVariable String id) {
        try {
            return ResponseEntity.ok(dockerService.inspectContainer(id));
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", "Error al inspeccionar contenedor: " + e.getMessage()));
        }
    }

    @GetMapping("/images")
    public ResponseEntity<?> images() {
        try {
            return ResponseEntity.ok(dockerService.getImages());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", "Error al obtener imágenes: " + e.getMessage()));
        }
    }

    @GetMapping("/networks")
    public ResponseEntity<?> networks() {
        try {
            return ResponseEntity.ok(dockerService.getNetworks());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", "Error al obtener redes: " + e.getMessage()));
        }
    }

    @GetMapping("/networks/{id}")
    public ResponseEntity<?> inspectNetwork(@PathVariable String id) {
        try {
            return ResponseEntity.ok(dockerService.inspectNetwork(id));
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", "Error al inspeccionar red: " + e.getMessage()));
        }
    }

    private ResponseEntity<Map<String, Object>> execDockerCommand(String action, String... ids) {
        List<String> cmd = new ArrayList<>();
        cmd.add(action);
        cmd.addAll(Arrays.asList(ids));
        return execDockerCommand(cmd);
    }

    private ResponseEntity<Map<String, Object>> execDockerCommand(List<String> args) {
        try {
            List<String> cmd = new ArrayList<>();
            cmd.add("docker");
            cmd.addAll(args);

            ProcessBuilder pb = new ProcessBuilder(cmd);
            Process process = pb.start();
            int exitCode = process.waitFor();

            String stdout = readStream(process.getInputStream());
            String stderr = readStream(process.getErrorStream());

            Map<String, Object> res = new LinkedHashMap<>();
            res.put("status", exitCode == 0 ? "ok" : "error");
            res.put("exitCode", exitCode);
            res.put("command", String.join(" ", cmd));
            if (!stdout.isEmpty()) res.put("output", stdout);
            if (!stderr.isEmpty()) res.put("error", stderr);
            return ResponseEntity.ok(res);
        } catch (Exception e) {
            Thread.currentThread().interrupt();
            return ResponseEntity.internalServerError()
                    .body(Map.of("status", "error", "message", e.getMessage()));
        }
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