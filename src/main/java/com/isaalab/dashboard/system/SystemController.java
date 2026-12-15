package com.isaalab.dashboard.system;

import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/system")
@RequiredArgsConstructor
public class SystemController {

    private final SystemService systemService;
    private final PowerService powerService;
    private final ProcessService processService;

    @GetMapping("/ip")
    public ResponseEntity<?> ip() {
        try {
            return ResponseEntity.ok(systemService.getIp());
        } catch (Exception e) {
            return ResponseEntity.ok(Map.of("local", "unknown"));
        }
    }

    @GetMapping
    public ResponseEntity<?> info() {
        try {
            return ResponseEntity.ok(systemService.getInfo());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/details")
    public ResponseEntity<?> details() {
        try {
            return ResponseEntity.ok(systemService.getDetails());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/ports")
    public ResponseEntity<?> ports() {
        try {
            return ResponseEntity.ok(systemService.getPorts());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/services")
    public ResponseEntity<?> services() {
        try {
            return ResponseEntity.ok(systemService.getServices());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/services/{name}/restart")
    public ResponseEntity<?> restartService(@PathVariable String name) {
        try {
            return ResponseEntity.ok(systemService.restartService(name));
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/monitor/off")
    public ResponseEntity<?> monitorOff() {
        try {
            return ResponseEntity.ok(powerService.monitorOff());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/keyboard/off")
    public ResponseEntity<?> keyboardOff() {
        try {
            return ResponseEntity.ok(powerService.keyboardOff());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/keyboard/on")
    public ResponseEntity<?> keyboardOn() {
        try {
            return ResponseEntity.ok(powerService.keyboardOn());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/keyboard/status")
    public ResponseEntity<?> keyboardStatus() {
        try {
            return ResponseEntity.ok(powerService.keyboardStatus());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/apt/update")
    public ResponseEntity<?> aptUpdate() {
        try {
            return ResponseEntity.ok(powerService.aptUpdate());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/apt/upgrade")
    public ResponseEntity<?> aptUpgrade() {
        try {
            return ResponseEntity.ok(powerService.aptUpgrade());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/apt/status")
    public ResponseEntity<?> aptStatus() {
        try {
            return ResponseEntity.ok(powerService.aptStatus());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/monitor/on")
    public ResponseEntity<?> monitorOn() {
        try {
            return ResponseEntity.ok(powerService.monitorOn());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/monitor/status")
    public ResponseEntity<?> monitorStatus() {
        try {
            return ResponseEntity.ok(powerService.monitorStatus());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/power/reboot")
    public ResponseEntity<?> reboot() {
        try {
            return ResponseEntity.ok(powerService.reboot());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/power/shutdown")
    public ResponseEntity<?> shutdown() {
        try {
            return ResponseEntity.ok(powerService.shutdown());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/power/reboot/schedule")
    public ResponseEntity<?> scheduleReboot(@RequestParam(defaultValue = "1") int minutes) {
        try {
            return ResponseEntity.ok(powerService.schedule("reboot", minutes));
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/power/shutdown/schedule")
    public ResponseEntity<?> scheduleShutdown(@RequestParam(defaultValue = "1") int minutes) {
        try {
            return ResponseEntity.ok(powerService.schedule("shutdown", minutes));
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/power/cancel")
    public ResponseEntity<?> cancelPower() {
        try {
            return ResponseEntity.ok(powerService.cancel());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/power/status")
    public ResponseEntity<?> powerStatus() {
        try {
            return ResponseEntity.ok(powerService.status());
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/processes")
    public ResponseEntity<?> processes(@RequestParam(defaultValue = "cpu") String sort) {
        try {
            return ResponseEntity.ok(processService.getProcesses(sort));
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/processes/{pid}/kill")
    public ResponseEntity<?> killProcess(@PathVariable String pid) {
        try {
            return ResponseEntity.ok(processService.killProcess(pid));
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of("error", e.getMessage()));
        }
    }
}