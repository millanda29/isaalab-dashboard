package com.isaalab.dashboard.system;

public record SystemInfo(
        double cpuPercent,
        double memoryPercent,
        long memoryUsed,
        long memoryTotal,
        long memoryAvailable,
        double swapPercent,
        long swapUsed,
        long swapTotal,
        double diskPercent,
        long diskUsed,
        long diskTotal,
        long diskAvailable,
        String uptime,
        String loadAvg,
        int cpuCores,
        double temperature
) {}
