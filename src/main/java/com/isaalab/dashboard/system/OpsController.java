package com.isaalab.dashboard.system;

import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/ops")
@RequiredArgsConstructor
public class OpsController {

    private final OpsService opsService;

    @GetMapping("/network")
    public ResponseEntity<?> network() {
        try {
            return ResponseEntity.ok(opsService.getNetworkOverview());
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/apps")
    public ResponseEntity<?> apps() {
        try {
            return ResponseEntity.ok(opsService.getServicesHealth());
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/backups")
    public ResponseEntity<?> backups() {
        try {
            return ResponseEntity.ok(opsService.getBackupsStatus());
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/backups/run")
    public ResponseEntity<?> runBackup() {
        try {
            return ResponseEntity.ok(opsService.runBackupNow());
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/journal")
    public ResponseEntity<?> journal(
            @RequestParam(defaultValue = "all") String unit,
            @RequestParam(defaultValue = "all") String priority,
            @RequestParam(defaultValue = "100") int lines) {
        try {
            return ResponseEntity.ok(opsService.getJournalLogs(unit, priority, lines));
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/security")
    public ResponseEntity<?> security() {
        try {
            return ResponseEntity.ok(opsService.getSecurityOverview());
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/storage")
    public ResponseEntity<?> storage() {
        try {
            return ResponseEntity.ok(opsService.getStorageOverview());
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("error", e.getMessage()));
        }
    }
}
