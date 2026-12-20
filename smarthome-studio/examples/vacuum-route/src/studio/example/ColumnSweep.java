
package studio.example;

import java.util.Comparator;
import smarthome.sdk.VacuumRoute;

public final class ColumnSweep implements VacuumRoute {
    @Override
    public String name() {
        return "Column sweep";
    }

    @Override
    public Cell target(Grid grid) {
        return grid.reachable().stream()
                .filter(cell -> !grid.cleaned().contains(cell))
                .min(Comparator.comparingInt(Cell::x)
                        .thenComparingInt(cell -> cell.x() % 2 == 0 ? cell.z() : -cell.z()))
                .orElse(null);
    }
}
