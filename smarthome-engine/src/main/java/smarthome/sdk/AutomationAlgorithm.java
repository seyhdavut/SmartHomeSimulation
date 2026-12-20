package smarthome.sdk;

import smarthome.core.Model.Snapshot;
import java.util.Map;

/** Trusted Java plugins only; a new instance is required for each run. */
public interface AutomationAlgorithm {
    String name();

    default void configure(Map<String, Double> parameters) {
    }

    default void reset() {
    }

    /**
     * Export the state needed to continue after a checkpoint. Stateless plugins may
     * use the defaults.
     */
    default Map<String, Double> saveState() {
        return Map.of();
    }

    default void restoreState(Map<String, Double> state) {
        if (!state.isEmpty())
            throw new IllegalArgumentException("Plugin does not accept persisted state");
    }

    void onStep(Snapshot snapshot, CommandBuffer commands);
}
