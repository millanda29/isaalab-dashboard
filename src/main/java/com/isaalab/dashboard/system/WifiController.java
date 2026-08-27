package com.isaalab.dashboard.system;

import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/wifi")
@RequiredArgsConstructor
public class WifiController {

    private final WifiService wifiService;

    @GetMapping("/status")
    public ResponseEntity<?> status() {
        try {
            return ResponseEntity.ok(wifiService.status());
        } catch (Exception e) {
            return error(e);
        }
    }

    @PostMapping("/enable")
    public ResponseEntity<?> enable() {
        try {
            return ResponseEntity.ok(wifiService.setEnabled(true));
        } catch (Exception e) {
            return error(e);
        }
    }

    @PostMapping("/disable")
    public ResponseEntity<?> disable() {
        try {
            return ResponseEntity.ok(wifiService.setEnabled(false));
        } catch (Exception e) {
            return error(e);
        }
    }

    @GetMapping("/scan")
    public ResponseEntity<?> scan() {
        try {
            return ResponseEntity.ok(wifiService.scan());
        } catch (Exception e) {
            return error(e);
        }
    }

    @PostMapping("/connect")
    public ResponseEntity<?> connect(@RequestBody Map<String, String> body) {
        try {
            String ssid = body.get("ssid");
            if (ssid == null || ssid.isEmpty()) {
                return ResponseEntity.badRequest().body(Map.of("error", "SSID requerido"));
            }
            return ResponseEntity.ok(wifiService.connect(ssid, body.get("password")));
        } catch (Exception e) {
            return error(e);
        }
    }

    @PostMapping("/disconnect")
    public ResponseEntity<?> disconnect() {
        try {
            return ResponseEntity.ok(wifiService.disconnect());
        } catch (Exception e) {
            return error(e);
        }
    }

    @GetMapping("/connections")
    public ResponseEntity<?> connections() {
        try {
            return ResponseEntity.ok(wifiService.connections());
        } catch (Exception e) {
            return error(e);
        }
    }

    @PostMapping("/forget/{name}")
    public ResponseEntity<?> forget(@PathVariable String name) {
        try {
            return ResponseEntity.ok(wifiService.forget(name));
        } catch (Exception e) {
            return error(e);
        }
    }

    private ResponseEntity<Map<String, String>> error(Exception e) {
        return ResponseEntity.internalServerError().body(Map.of("error", e.getMessage()));
    }
}
