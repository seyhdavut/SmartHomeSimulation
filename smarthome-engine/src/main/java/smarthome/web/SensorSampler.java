
package smarthome.web;

import static smarthome.web.Experiment.*;

import java.util.ArrayList;
import java.util.Map;
import java.util.Random;
import smarthome.core.Model;
import smarthome.physics.Thermal;

final class SensorSampler {
    private final StudioWorld world;
    private final int seed;

    private final Signals signals;

    SensorSampler(StudioWorld world, int seed, Signals signals) {
        this.signals = signals;
        this.world = world;
        this.seed = seed;
    }

    void advance(Model.Snapshot snapshot, Map<String, Thermal.Boundary> boundaries, Map<String, SensorState> states) {
        for (Model.Device device : snapshot.devices()) {
            DeviceSpec spec = world.spec(device.id());
            if (!"sensor".equals(spec.category())) continue;
            SensorState previous = states.getOrDefault(device.id(), new SensorState(0, null, java.util.List.of()));
            var pending = new ArrayList<Measurement>();
            Measurement delivered = previous.delivered();
            for (Measurement sample : previous.pending()) {
                if (sample.arrivedAt() <= snapshot.second() && device.online()) delivered = sample;
                else if (sample.arrivedAt() > snapshot.second()) pending.add(sample);
            }

            long sequence = previous.nextSample();
            double rate = spec.samplingRateHz();
            if (rate > 0) {
                Model.Room room = snapshot.room(device.room());
                for (double measuredAt = sequence / rate; measuredAt <= snapshot.second(); measuredAt = ++sequence / rate) {
                    if (!device.online() || !device.on() || spec.faultInjected().equals("packet_loss")) continue;
                    double value = ideal(snapshot, room, spec, boundaries.get(room.id()));
                    double drift = spec.faultInjected().equals("sensor_drift") || world.sensorFault(snapshot.second())
                            ? Math.max(.5, spec.noiseSigma() * 4) : 0;
                    double noise = spec.noiseSigma() * new Random(seed + 1_000_003L * sequence + device.id().hashCode()).nextGaussian();
                    var sample = new Measurement(value + drift + noise, unit(spec.type()), !device.failed(),
                            measuredAt, measuredAt + spec.measurementDelaySec());
                    if (sample.arrivedAt() <= snapshot.second()) delivered = sample;
                    else pending.add(sample);
                }
            }
            if (delivered != null && (!device.online() || !device.on() || device.failed()
                    || spec.faultInjected().equals("packet_loss"))) {
                delivered = new Measurement(delivered.value(), delivered.unit(), false, delivered.measuredAt(), delivered.arrivedAt());
            }
            states.put(device.id(), new SensorState(sequence, delivered, pending));
        }
    }

    private double ideal(Model.Snapshot snapshot, Model.Room room, DeviceSpec spec, Thermal.Boundary boundary) {
        return switch (spec.type()) {
            case "thermistor" -> room.temperature();
            case "hygrometer" -> room.humidity();
            case "co2_sensor" -> room.co2();
            case "occupancy_radar" -> world.occupants(room.id());
            case "power_meter" -> snapshot.devices().stream()
                    .filter(device -> device.room().equals(room.id())).mapToDouble(Thermal::electric).sum();
            case "airflow_probe" -> smarthome.physics.Airflow.sample(room, snapshot.devices(),
                    spec.x() - world.room(room.id()).x(), spec.y() - world.room(room.id()).y()).speed();
            case "lux_sensor" -> room.lux();
            case "sound_meter" -> signals.noiseDb(spec.x(), spec.y());
            default -> StudioWorld.airChanges(room, snapshot.devices(), boundary);
        };
    }

    private static String unit(String type) {
        return switch (type) {
            case "thermistor" -> "°C";
            case "hygrometer" -> "%";
            case "co2_sensor" -> "ppm";
            case "occupancy_radar" -> "people";
            case "power_meter" -> "W";
            case "airflow_probe" -> "m/s";
            case "lux_sensor" -> "lx";
            case "sound_meter" -> "dB";
            default -> "ACH";
        };
    }
}
