
package smarthome.web;

import static smarthome.web.Experiment.*;

import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.function.ToDoubleFunction;
import smarthome.core.Model;
import smarthome.core.Simulation;
import smarthome.sdk.CommandBuffer;

final class RuleEngine {
    private final List<Rule> rules;

    RuleEngine(List<Rule> rules) {
        this.rules = rules.stream().sorted(Comparator.comparingInt(Rule::priority).reversed()
                .thenComparing(Rule::id)).toList();
    }

    void apply(Simulation simulation, Map<String, SensorState> sensors, Map<String, VacuumMotion> vacuums,
               Map<String, String> audio, ToDoubleFunction<String> roomNoise) {
        var claimed = new HashSet<String>();
        for (Rule rule : rules) {
            var snapshot = simulation.snapshot();
            if (!matches(rule.when(), snapshot, sensors, roomNoise)) continue;
            var currentTargets = new HashSet<String>();
            for (Action action : rule.actions()) {
                if (claimed.contains(action.deviceId())) continue;
                Model.Device device = simulation.snapshot().device(action.deviceId());
                if (!device.online() || device.failed()) continue;
                simulation.command(new CommandBuffer.Command(device.id(),
                        action.power() == null ? device.on() : action.power(), device.mode(),
                        action.setpoint() == null ? device.target() : action.setpoint(),
                        action.fan() == null ? device.fan() : action.fan()));
                if ("return_to_dock".equals(action.command())) vacuums.get(device.id()).returnToDock();
                if ("play".equals(action.command()) || "pause".equals(action.command())) {
                    audio.put(device.id(), action.command());
                }
                currentTargets.add(device.id());
            }
            claimed.addAll(currentTargets);
        }
    }

    private boolean matches(Expr expression, Model.Snapshot snapshot, Map<String, SensorState> sensors,
                            ToDoubleFunction<String> roomNoise) {
        return switch (expression.op()) {
            case "and" -> expression.items().stream().allMatch(item -> matches(item, snapshot, sensors, roomNoise));
            case "or" -> expression.items().stream().anyMatch(item -> matches(item, snapshot, sensors, roomNoise));
            case "test" -> test(expression, snapshot, sensors, roomNoise);
            default -> throw new IllegalArgumentException("Unsupported condition " + expression.op());
        };
    }

    private static boolean test(Expr expression, Model.Snapshot snapshot, Map<String, SensorState> sensors,
                                ToDoubleFunction<String> roomNoise) {
        if ("device".equals(expression.source())) {
            Model.Device device = snapshot.device(expression.id());
            boolean state = switch (expression.metric()) {
                case "on" -> device.on();
                case "online" -> device.online();
                case "failed" -> device.failed();
                default -> throw new IllegalArgumentException("Unsupported device metric " + expression.metric());
            };
            return state == expression.state();
        }
        double value;
        if ("sensor".equals(expression.source())) {
            SensorState sensor = sensors.get(expression.id());
            if (sensor == null || sensor.delivered() == null || !sensor.delivered().valid()) return false;
            value = sensor.delivered().value();
        } else {
            Model.Room room = snapshot.room(expression.id());
            value = switch (expression.metric()) {
                case "temperature" -> room.temperature();
                case "humidity" -> room.humidity();
                case "co2" -> room.co2();
                case "lux" -> room.lux();
                case "noise" -> roomNoise.applyAsDouble(room.id());
                case "energyWh" -> room.energyWh();
                default -> throw new IllegalArgumentException("Unsupported room metric " + expression.metric());
            };
        }
        return switch (expression.compare()) {
            case "gt" -> value > expression.value();
            case "gte" -> value >= expression.value();
            case "lt" -> value < expression.value();
            case "lte" -> value <= expression.value();
            case "eq" -> value == expression.value();
            default -> throw new IllegalArgumentException("Unsupported comparison " + expression.compare());
        };
    }
}
