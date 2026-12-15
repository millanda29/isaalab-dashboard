package com.isaalab.dashboard.docker;

public record ContainerInfo(
        String containerId,
        String name,
        String image,
        String status,
        String ports,
        String project,
        String state,
        String health,
        String created
) {}
