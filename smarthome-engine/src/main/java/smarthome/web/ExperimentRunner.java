
package smarthome.web;

import static smarthome.web.Experiment.*;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import smarthome.core.Model;
import smarthome.core.Simulation;
import smarthome.physics.EnvironmentField;
import smarthome.physics.Thermal;
import smarthome.sdk.AutomationAlgorithm;
import smarthome.sdk.CommandBuffer;
import smarthome.sdk.VacuumRoute;

final class ExperimentRunner {
    private final Simulation simulation = new Simulation();
    private final Definition definition;
    private final StudioWorld world;
    private final SensorSampler sampler;
    private final RuleEngine rules;
    private final AutomationAlgorithm controller;
    private final Signals signals;
    private final Map<String, AutomationAlgorithm> deviceControllers = new LinkedHashMap<>();
    private final Map<String, VacuumRoute> deviceRoutes = new LinkedHashMap<>();
    private final VacuumRoute route;
    private final Map<String, SensorState> sensors = new LinkedHashMap<>();
    private final Map<String, VacuumMotion> vacuums = new LinkedHashMap<>();
    private final Map<String, Double> energy = new LinkedHashMap<>();
    private final Map<String, String> audioCommands = new LinkedHashMap<>();

    ExperimentRunner(Definition definition, Checkpoint previous, EngineAlgorithms algorithms) throws Exception {
        this.definition = definition;
        world = new StudioWorld(definition);
        signals = new Signals(world, definition);
        sampler = new SensorSampler(world, definition.seed(), signals);
        rules = new RuleEngine(definition.pipeline().rules());
        controller = definition.pipeline().stages().contains("algorithm") ? algorithms.controller(definition.pipeline().controller()) : null;
        route = algorithms.route(definition.pipeline().route());
        simulation.restore(previous == null ? world.initial() : previous.world(), false);
        if (controller != null) {
            controller.configure(Map.copyOf(definition.pipeline().controller().parameters()));
            controller.reset();
            if (previous != null) controller.restoreState(previous.pluginState());
        }
        if (previous != null) {
            sensors.putAll(previous.sensors());
            energy.putAll(previous.deviceEnergyWh());
            audioCommands.putAll(previous.audioCommands());
        }
        definition.devices().forEach(spec -> {
            if (spec.audio() != null) audioCommands.put(spec.id(), spec.audio());
        });
        boolean deciding = definition.pipeline().stages().contains("algorithm");
        for (Model.Device device : simulation.snapshot().devices()) {
            String algorithm = world.spec(device.id()).algorithm();
            if (algorithm != null) {
                var own = new Algorithm(algorithm, Map.of(), null);
                if (device.kind() == Model.Kind.VACUUM) deviceRoutes.put(device.id(), algorithms.route(own));
                else if (deciding && (device.kind() == Model.Kind.AC || device.kind() == Model.Kind.HEATER)) {
                    deviceControllers.put(device.id(), algorithms.controller(own));
                }
            }
            if (device.kind() != Model.Kind.VACUUM) continue;
            vacuums.put(device.id(), new VacuumMotion(world, definition, world.spec(device.id()),
                    world.vacuum(device.id()),
                    previous == null ? null : previous.vacuums().get(device.id())));
        }
    }

    /**
     * Folds edited parameters into a running checkpoint: the clock, room air and energy totals
     * survive, and only devices whose specification changed are rebuilt.
     */
    static Checkpoint patch(Definition before, Definition after, Checkpoint previous) {
        var world = new StudioWorld(after);
        var oldWorld = new StudioWorld(before);
        var initial = world.initial();
        var state = previous.world();

        var rooms = new ArrayList<Model.Room>();
        for (Model.Room fresh : initial.rooms()) {
            var current = state.rooms().stream().filter(room -> room.id().equals(fresh.id())).findFirst().orElse(null);
            rooms.add(current == null ? fresh : new Model.Room(fresh.id(), fresh.name(), fresh.width(), fresh.depth(),
                    fresh.height(), current.temperature(), current.humidity(), current.co2(), current.lux(),
                    current.energyWh()));
        }

        var sensors = new LinkedHashMap<>(previous.sensors());
        var vacuums = new LinkedHashMap<>(previous.vacuums());
        var energy = new LinkedHashMap<>(previous.deviceEnergyWh());
        var audio = new LinkedHashMap<>(previous.audioCommands());
        var devices = new ArrayList<Model.Device>();
        for (Model.Device fresh : initial.devices()) {
            String id = fresh.id();
            var current = state.devices().stream().filter(device -> device.id().equals(id)).findFirst().orElse(null);
            var spec = world.spec(id);
            var old = oldWorld.spec(id);
            boolean sameTarget = old != null && (spec.setpoint() != null
                    || oldWorld.room(old.roomId()).targetTempC() == world.room(spec.roomId()).targetTempC());
            if (current != null && spec.equals(old) && sameTarget) {
                devices.add(current);
                continue;
            }
            boolean moved = old == null || old.x() != spec.x() || old.y() != spec.y()
                    || !old.roomId().equals(spec.roomId());
            // A different room list changes the vacuum's map, so it starts over from its dock.
            if (old != null && !java.util.Objects.equals(old.rooms(), spec.rooms())) moved = true;
            if (moved || !old.type().equals(spec.type())) {
                sensors.remove(id);
                vacuums.remove(id);
            }
            // Switching a finished vacuum off and on again starts a new cleaning pass.
            if (old != null && !old.enabled() && spec.enabled()) {
                var motion = vacuums.get(id);
                if (motion != null && motion.status().equals("complete")) vacuums.remove(id);
            }
            if (current != null && !moved && fresh.kind() == Model.Kind.VACUUM) {
                fresh = fresh.position(current.x(), current.y(), current.z());
            }
            devices.add(fresh);
        }
        var ids = devices.stream().map(Model.Device::id).collect(java.util.stream.Collectors.toSet());
        sensors.keySet().retainAll(ids);
        vacuums.keySet().retainAll(ids);
        energy.keySet().retainAll(ids);
        audio.keySet().retainAll(ids);

        var snapshot = new Model.Snapshot(state.second(), world.environment(state.second()), rooms, devices,
                state.rules(), List.of(), state.events());
        return new Checkpoint(snapshot, sensors, vacuums, energy, previous.pluginState(), audio);
    }

    Step advance(int seconds, int interval) {
        var frames = new ArrayList<Frame>();
        var events = new ArrayList<Model.Event>();
        if (seconds == 0) frames.add(frame(List.of()));
        for (int elapsed = 1; elapsed <= seconds; elapsed++) {
            advanceOneSecond();
            events.addAll(simulation.drainEvents());
            if (elapsed % interval == 0 || elapsed == seconds) {
                frames.add(frame(List.copyOf(events)));
                events.clear();
            }
        }
        var motions = new LinkedHashMap<String, VacuumState>();
        vacuums.forEach((id, vacuum) -> motions.put(id, vacuum.save()));
        var state = new Checkpoint(simulation.snapshot(), sensors, motions, energy,
                controller == null ? Map.of() : Map.copyOf(controller.saveState()), audioCommands);
        return new Step(state, frames);
    }

    private void advanceOneSecond() {
        selectModes();
        var snapshot = simulation.snapshot();
        var boundaries = world.boundaries(snapshot);
        followMusicSystems(snapshot);
        signals.update(snapshot, vacuums, audioCommands);
        if (definition.pipeline().stages().contains("sensor")) sampler.advance(snapshot, boundaries, sensors);
        runControllers(snapshot);
        Map<String, String> previousMotion = new LinkedHashMap<>();
        vacuums.forEach((id, vacuum) -> previousMotion.put(id, vacuum.status()));
        if (definition.pipeline().stages().contains("command")) rules.apply(simulation, sensors, vacuums, audioCommands, this::roomNoise);
        // A rule may have just started or stopped a music system; its speakers follow in the same second.
        followMusicSystems(simulation.snapshot());
        var loads = new LinkedHashMap<String, Double>();
        for (Model.Device device : simulation.snapshot().devices()) {
            VacuumMotion vacuum = vacuums.get(device.id());
            if (vacuum != null) {
                var own = deviceRoutes.get(device.id());
                vacuum.step(device, own == null ? route : own,
                        own == null ? definition.pipeline().route().parameters() : Map.of());
                simulation.position(device.id(), vacuum.x(), vacuum.z());
                if (!vacuum.status().equals(previousMotion.get(device.id()))) {
                    simulation.note("VACUUM", device.id() + " " + vacuum.status());
                }
            }
            double watts = deviceWatts(device, vacuum);
            loads.put(device.id(), watts);
            energy.merge(device.id(), watts / 3600, Double::sum);
        }
        simulation.step(boundaries, loads);
        simulation.environment(world.environment(snapshot.second() + 1), false);
    }

    /** The simulation-wide algorithm drives every device except those that picked their own. */
    private void runControllers(Model.Snapshot snapshot) {
        if (controller == null && deviceControllers.isEmpty()) return;
        var readings = new ArrayList<Model.Reading>();
        sensors.forEach((id, sensor) -> {
            Measurement sample = sensor.delivered();
            if (sample != null) readings.add(new Model.Reading(id, world.spec(id).roomId(),
                    sample.unit(), sample.value(), sample.valid(), sample.measuredAt(), sample.arrivedAt()));
        });
        var view = new Model.Snapshot(snapshot.second(), snapshot.environment(), snapshot.rooms(),
                snapshot.devices(), snapshot.rules(), readings, List.of());
        var commands = new CommandBuffer();
        if (controller != null) {
            controller.onStep(view, commands);
            commands.commands().stream()
                    .filter(command -> world.spec(command.id()) == null
                            || !world.spec(command.id()).isManual() && !deviceControllers.containsKey(command.id()))
                    .forEach(simulation::command);
        }
        deviceControllers.forEach((id, own) -> {
            if (world.spec(id).isManual()) return;
            var chosen = new CommandBuffer();
            own.onStep(view, chosen);
            chosen.commands().stream().filter(command -> command.id().equals(id)).forEach(simulation::command);
        });
    }

    /** Auto mode switches between heating and cooling with a 1 °C band around the setpoint. */
    private void selectModes() {
        var snapshot = simulation.snapshot();
        for (Model.Device device : snapshot.devices()) {
            if (device.kind() != Model.Kind.AC || !world.spec(device.id()).isAutoMode()) continue;
            double error = snapshot.room(device.room()).temperature() - device.target();
            Model.Mode mode = error > 1 ? Model.Mode.COOL : error < -1 ? Model.Mode.HEAT : device.mode();
            if (mode != device.mode()) {
                simulation.command(new CommandBuffer.Command(device.id(), device.on(), mode, device.target(), device.fan()));
            }
        }
    }

    private Frame frame(List<Model.Event> events) {
        var snapshot = simulation.snapshot();
        var boundaries = world.boundaries(snapshot);
        var byRoom = new LinkedHashMap<String, Double>();
        followMusicSystems(snapshot);
        signals.update(snapshot, vacuums, audioCommands);
        var devices = new ArrayList<DeviceSample>();
        for (Model.Device device : snapshot.devices()) {
            VacuumMotion vacuum = vacuums.get(device.id());
            double watts = deviceWatts(device, vacuum);
            byRoom.merge(device.room(), watts, Double::sum);
            var room = world.room(device.room());
            var sensor = sensors.get(device.id());
            devices.add(new DeviceSample(device.id(), device.on(), device.online(), device.failed(),
                    room.x() + device.x(), room.y() + device.z(), device.target(), watts,
                    energy.getOrDefault(device.id(), 0.0), sensor == null ? null : sensor.delivered(),
                    audioCommands.get(device.id()), device.mode().name().toLowerCase(java.util.Locale.ROOT),
                    device.fan(), signals.emittedDb(device.id()),
                    signals.rssiDbm(room.x() + device.x(), room.y() + device.z())));
        }
        var rooms = snapshot.rooms().stream().map(room -> new RoomSample(room.id(), room.temperature(), room.humidity(),
                room.co2(), room.lux(), StudioWorld.airChanges(room, snapshot.devices(), boundaries.get(room.id())),
                room.energyWh(), byRoom.getOrDefault(room.id(), 0.0), roomNoise(room.id()))).toList();
        var vacuumReports = vacuums.entrySet().stream().map(entry -> entry.getValue().report(entry.getKey())).toList();
        double ambientLux = 50 + snapshot.environment().sunlight() * 350;
        var fields = snapshot.rooms().stream().map(room -> {
            var grid = EnvironmentField.sample(room, snapshot.devices(), ambientLux,
                    snapshot.environment().outdoor());
            var spec = world.room(room.id());
            var cells = java.util.stream.IntStream.range(0, grid.cells().size()).mapToObj(index -> {
                var cell = grid.cells().get(index);
                double x = spec.x() + (index % grid.cols() + .5) * spec.width() / grid.cols();
                double z = spec.y() + (index / grid.cols() + .5) * spec.height() / grid.rows();
                return new FieldSample(cell.tempC(), cell.humidityPct(), cell.lux(), cell.vx(), cell.vz(),
                        signals.noiseDb(x, z), signals.rssiDbm(x, z));
            }).toList();
            return new RoomField(grid.roomId(), grid.cols(), grid.rows(), grid.cellMeters(), cells);
        }).toList();
        return new Frame(snapshot.second(), snapshot.environment().outdoor(), rooms, devices, vacuumReports, snapshot.energyWh(),
                byRoom.values().stream().mapToDouble(Double::doubleValue).sum(), events, fields);
    }

    /** A speaker is only an output: it plays exactly while its music system does, and is silent without one. */
    private void followMusicSystems(Model.Snapshot snapshot) {
        var systems = snapshot.devices().stream().filter(device -> device.kind() == Model.Kind.MUSIC_SYSTEM).toList();
        for (Model.Device speaker : snapshot.devices()) {
            if (speaker.kind() != Model.Kind.SMART_SPEAKER) continue;
            String source = world.spec(speaker.id()).source();
            var system = "none".equals(source) || systems.isEmpty() ? null : systems.stream()
                    .filter(device -> device.id().equals(source)).findFirst().orElse(systems.getFirst());
            boolean playing = system != null && system.on() && system.online() && !system.failed()
                    && "play".equals(audioCommands.get(system.id()));
            audioCommands.put(speaker.id(), playing ? "play" : "pause");
        }
    }

    private double roomNoise(String roomId) {
        var room = world.room(roomId);
        return signals.noiseDb(room.x() + room.width() / 2, room.y() + room.height() / 2);
    }

    private double deviceWatts(Model.Device device, VacuumMotion vacuum) {
        if (vacuum != null) return vacuum.electricalWatts(device);
        if (!device.on() && world.spec(device.id()).category().equals("sensor")) return 0;
        // A heater's own thermostat opens the circuit once the room is 1 °C past the setpoint.
        if (device.kind() == Model.Kind.HEATER
                && simulation.snapshot().room(device.room()).temperature() >= device.target() + 1) return 0;
        return Thermal.electric(device);
    }
}
