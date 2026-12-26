
package smarthome.web;

import static smarthome.web.Experiment.*;

import java.io.IOException;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;
import java.util.ServiceLoader;
import smarthome.core.Model;
import smarthome.sdk.AutomationAlgorithm;
import smarthome.sdk.CommandBuffer;
import smarthome.sdk.VacuumRoute;

final class EngineAlgorithms implements AutoCloseable {
    private final Path artifacts;
    private final List<URLClassLoader> loaders = new ArrayList<>();

    EngineAlgorithms(Path artifacts) {
        this.artifacts = artifacts;
    }

    AutomationAlgorithm controller(Algorithm selection) throws Exception {
        if (selection.artifact() != null) return load(selection.artifact(), AutomationAlgorithm.class);
        return switch (selection.id()) {
            case "manual" -> null;
            case "hysteresis", "proportional", "heuristic" -> thermalController(selection);
            default -> throw new IllegalArgumentException("Unknown controller " + selection.id());
        };
    }

    VacuumRoute route(Algorithm selection) throws Exception {
        if (selection.artifact() != null) return load(selection.artifact(), VacuumRoute.class);
        return switch (selection.id()) {
            case "row-sweep" -> route("Row sweep", grid -> grid.reachable().stream()
                    .filter(cell -> !grid.cleaned().contains(cell)).min(Comparator.comparingInt(VacuumRoute.Cell::z)
                        .thenComparingInt(cell -> cell.z() % 2 == 0 ? cell.x() : -cell.x())).orElse(null));
            case "nearest-cell" -> route("Nearest cell", grid -> grid.reachable().stream()
                    .filter(cell -> !grid.cleaned().contains(cell))
                    .min(Comparator.comparingInt(cell -> VacuumMotion.distance(grid.current(), cell))).orElse(null));
            // Nearby cells first; among those, corners and edges before they are left stranded.
            case "heuristic" -> route("Heuristic", grid -> {
                var dirty = new java.util.HashSet<>(grid.reachable());
                dirty.removeAll(grid.cleaned());
                return dirty.stream().min(Comparator
                        .<VacuumRoute.Cell>comparingInt(cell -> 4 * VacuumMotion.distance(grid.current(), cell)
                                + (int) dirty.stream().filter(other -> VacuumMotion.distance(cell, other) == 1).count())
                        .thenComparingInt(VacuumRoute.Cell::z).thenComparingInt(VacuumRoute.Cell::x)).orElse(null);
            });
            default -> throw new IllegalArgumentException("Unknown route " + selection.id());
        };
    }

    private static VacuumRoute route(String name, java.util.function.Function<VacuumRoute.Grid, VacuumRoute.Cell> choose) {
        return new VacuumRoute() {
            @Override public String name() { return name; }
            @Override public Cell target(Grid grid) { return choose.apply(grid); }
        };
    }

    private static AutomationAlgorithm thermalController(Algorithm selection) {
        boolean hysteresis = selection.id().equals("hysteresis");
        double deadband = Math.clamp(selection.parameters().getOrDefault("deadband", hysteresis ? .5 : .1), .05, 5);
        double gain = Math.clamp(selection.parameters().getOrDefault("gain", 1.0 / 3), .02, 2);
        boolean heuristic = selection.id().equals("heuristic");
        return new AutomationAlgorithm() {
            @Override public String name() { return heuristic ? "Heuristic" : hysteresis ? "Hysteresis" : "Proportional"; }

            @Override public void onStep(Model.Snapshot snapshot, CommandBuffer commands) {
                for (Model.Device device : snapshot.devices()) {
                    if (!device.online() || device.failed()) continue;
                    if (device.kind() != Model.Kind.AC && device.kind() != Model.Kind.HEATER) continue;
                    double error = snapshot.room(device.room()).temperature() - device.target();
                    if (device.mode() == Model.Mode.HEAT) error = -error;
                    boolean on;
                    double fan;
                    if (heuristic) {
                        // Rules of thumb: far from the target run flat out, near it ease off, at it just hold.
                        on = error > .3 || device.on() && error > -.3;
                        fan = error > 1.5 ? 1 : error > .3 ? .5 : .2;
                    } else {
                        on = error > deadband || hysteresis && device.on() && error > -deadband;
                        fan = hysteresis ? device.fan() : Math.clamp(Math.abs(error) * gain, .15, 1);
                    }
                    commands.control(device.id(), on, device.mode(), device.target(), fan);
                }
            }
        };
    }

    private <T> T load(Artifact artifact, Class<T> service) throws Exception {
        if (!artifact.sha256().matches("[a-f0-9]{64}")) throw new IllegalArgumentException("Invalid plugin digest");
        Path path = artifacts.resolve(artifact.sha256() + ".jar");
        if (!Files.isRegularFile(path)) throw new IllegalArgumentException("Plugin artifact is missing: " + artifact.sha256());
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (var input = new java.security.DigestInputStream(Files.newInputStream(path), digest)) {
            input.transferTo(java.io.OutputStream.nullOutputStream());
        }
        if (!HexFormat.of().formatHex(digest.digest()).equals(artifact.sha256())) {
            throw new IllegalArgumentException("Plugin artifact failed integrity verification");
        }
        var loader = new URLClassLoader(new URL[] { path.toUri().toURL() }, service.getClassLoader());
        loaders.add(loader);
        return ServiceLoader.load(service, loader).stream()
                .filter(provider -> provider.type().getName().equals(artifact.provider()))
                .findFirst().orElseThrow(() -> new IllegalArgumentException("Provider is absent: " + artifact.provider())).get();
    }

    @Override public void close() throws IOException {
        IOException failure = null;
        for (URLClassLoader loader : loaders) {
            try {
                loader.close();
            } catch (IOException error) {
                if (failure == null) failure = error;
                else failure.addSuppressed(error);
            }
        }
        if (failure != null) throw failure;
    }
}
