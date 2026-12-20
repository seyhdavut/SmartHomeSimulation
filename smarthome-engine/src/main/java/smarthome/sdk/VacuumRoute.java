
package smarthome.sdk;

import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Trusted Java SPI. The engine checks returned coordinates and owns movement
 * and battery state.
 */
public interface VacuumRoute {
    record Cell(int x, int z) {
    }

    record Grid(int columns, int rows, Cell current, Cell dock, Set<Cell> blocked,
            Set<Cell> cleaned, List<Cell> reachable, Map<String, Double> parameters) {
        public Grid {
            blocked = Set.copyOf(blocked);
            cleaned = Set.copyOf(cleaned);
            reachable = List.copyOf(reachable);
            parameters = Map.copyOf(parameters);
        }
    }

    String name();

    /**
     * Return a reachable target cell, or null to return to the dock. Derive
     * decisions from the supplied state.
     */
    Cell target(Grid grid);
}
