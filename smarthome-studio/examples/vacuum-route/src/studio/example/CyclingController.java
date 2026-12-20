
package studio.example;

import java.util.Map;
import smarthome.core.Model.Kind;
import smarthome.core.Model.Snapshot;
import smarthome.sdk.AutomationAlgorithm;
import smarthome.sdk.CommandBuffer;

/** Example of plugin state that survives a checkpoint. */
public final class CyclingController implements AutomationAlgorithm {
    private int period = 6;
    private int seconds;

    @Override
    public String name() {
        return "Cycling light controller";
    }

    @Override
    public void configure(Map<String, Double> parameters) {
        period = Math.clamp(parameters.getOrDefault("period", 6.0).intValue(), 2, 600);
    }

    @Override
    public void reset() {
        seconds = 0;
    }

    @Override
    public void onStep(Snapshot snapshot, CommandBuffer commands) {
        seconds++;
        boolean on = seconds / period % 2 == 1;
        snapshot.devices().stream().filter(device -> device.kind() == Kind.BULB)
                .forEach(device -> commands.control(device.id(), on, device.mode(), device.target(), device.fan()));
    }

    @Override
    public Map<String, Double> saveState() {
        return Map.of("seconds", (double) seconds);
    }

    @Override
    public void restoreState(Map<String, Double> state) {
        seconds = state.getOrDefault("seconds", 0.0).intValue();
    }
}
