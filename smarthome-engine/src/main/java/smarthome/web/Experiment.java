
package smarthome.web;

import java.util.List;
import java.util.Map;
import smarthome.core.Model;
import smarthome.sdk.VacuumRoute.Cell;

final class Experiment {
    private Experiment() {}

    record Definition(String name, int seed, List<RoomSpec> rooms, List<DeviceSpec> devices,
                      List<Portal> portals, Environment environment, Pipeline pipeline, WeatherProfile profile) {}

    record RoomSpec(String id, String name, double x, double y, double width, double height, double ceilingHeight,
                    double insulationRValue, double targetTempC, double currentTempC, double humidityPct,
                    double co2Ppm, int occupantCount, String soundInsulation) {}

    record DeviceSpec(String id, String name, String type, String category, String roomId, double x, double y,
                      boolean enabled, boolean online, boolean failed, double maxPowerWatts, Double setpoint,
                      double samplingRateHz, double noiseSigma, double measurementDelaySec, String faultInjected,
                      ModelSpec model, String mode, Double fan, Boolean manual, String audio, List<String> rooms,
                      String algorithm, Double volume, String track,
                      String source) {
        boolean isManual() {
            return manual != null && manual;
        }

        /** An unset mode lets the engine pick heating or cooling from the room temperature. */
        boolean isAutoMode() {
            return mode == null || mode.equals("auto");
        }
    }

    record ModelSpec(String id, String version, Model.Kind kind, double watts, double thermalCapacityWatts,
                     VacuumSpec vacuum) {}

    record VacuumSpec(double cellMeters, double speedMetersPerSec, double batteryWh, double returnAtPct) {}

    record Portal(String type, String roomId, String targetRoomId, String wall, double offsetMeters,
                  double widthMeters, double openFraction) {}

    record Environment(double outdoorTempC, double outdoorHumidityPct, double solarIrradianceWm2,
                       double ambientCo2Ppm, double windSpeedMs) {}

    record WeatherProfile(int seconds, double fromC, double toC, int occupants, boolean injectSensorFault) {}

    record Pipeline(int version, List<String> stages, Algorithm controller, Algorithm route,
                    List<Rule> rules, List<Obstacle> obstacles) {}

    record Algorithm(String id, Map<String, Double> parameters, Artifact artifact) {}

    record Artifact(String sha256, String provider) {}

    record Obstacle(String roomId, double x, double z, double width, double depth) {}

    record Rule(String id, int priority, Expr when, List<Action> actions) {}

    record Expr(String op, List<Expr> items, String source, String id, String metric,
                String compare, Double value, Boolean state) {}

    record Action(String deviceId, Boolean power, Double setpoint, Double fan, String command) {}

    record Measurement(double value, String unit, boolean valid, double measuredAt, double arrivedAt) {}

    record SensorState(long nextSample, Measurement delivered, List<Measurement> pending) {}

    record VacuumState(Cell cell, double moveBudget, double batteryWh, List<Cell> cleaned, long cleaningSeconds,
                       double energyWh, int collisions, int dockReturns, String status) {}

    record Checkpoint(Model.Snapshot world, Map<String, SensorState> sensors, Map<String, VacuumState> vacuums,
                      Map<String, Double> deviceEnergyWh, Map<String, Double> pluginState,
                      Map<String, String> audioCommands) {}

    record RoomSample(String id, double temperatureC, double humidityPct, double co2Ppm, double lux,
                      double airflowAch, double energyWh, double powerWatts, double noiseDb) {}

    record DeviceSample(String id, boolean on, boolean online, boolean failed, double x, double y, double setpoint,
                        double powerWatts, double energyWh, Measurement measurement, String command,
                        String mode, double fan, double soundDb, double rssiDbm) {}

    record VacuumReport(String deviceId, double coveragePct, double areaM2, long cleaningSeconds,
                        double energyWh, int collisions, int dockReturns, double batteryPct, String status) {}

    record FieldSample(double tempC, double humidityPct, double lux, double vx, double vz,
                       double noiseDb, double rssiDbm) {}

    record RoomField(String roomId, int cols, int rows, double cellMeters, List<FieldSample> cells) {}

    record Frame(long second, double outdoorC, List<RoomSample> rooms, List<DeviceSample> devices,
                 List<VacuumReport> vacuum, double totalEnergyWh, double totalPowerWatts, List<Model.Event> events,
                 List<RoomField> fields) {}

    record Step(Checkpoint checkpoint, List<Frame> frames) {}
}
