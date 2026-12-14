
package smarthome.web;

import static smarthome.web.Experiment.*;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import smarthome.core.Model;
import smarthome.sdk.VacuumRoute;
import smarthome.sdk.VacuumRoute.Cell;
import smarthome.sdk.VacuumRoute.Grid;

final class VacuumMotion {
    private final VacuumSpec model;
    private final int columns;
    private final int rows;
    private final Cell dock;
    private final Set<Cell> blocked;
    private final Map<Cell, Cell> pathsToDock;
    private final List<Cell> reachable;
    private final Set<Cell> cleaned = new LinkedHashSet<>();
    private Cell cell;
    private double moveBudget;
    private double batteryWh;
    private long cleaningSeconds;
    private double energyWh;
    private int collisions;
    private int dockReturns;
    private String status;

    VacuumMotion(RoomSpec room, DeviceSpec device, VacuumSpec model, List<Obstacle> obstacles, VacuumState previous) {
        this.model = model;
        columns = Math.max(1, (int) Math.floor(room.width() / model.cellMeters()));
        rows = Math.max(1, (int) Math.floor(room.height() / model.cellMeters()));
        dock = new Cell(Math.clamp((int) ((device.x() - room.x()) / model.cellMeters()), 0, columns - 1),
                Math.clamp((int) ((device.y() - room.y()) / model.cellMeters()), 0, rows - 1));
        blocked = blockedCells(room, obstacles);
        if (blocked.contains(dock))
            throw new IllegalArgumentException("Vacuum dock is inside an obstacle: " + device.id());
        pathsToDock = pathsFrom(dock);
        reachable = pathsToDock.keySet().stream().sorted(Comparator.comparingInt(Cell::z).thenComparingInt(Cell::x))
                .toList();
        cell = dock;
        batteryWh = model.batteryWh();
        status = "docked";
        if (previous != null)
            restore(previous);
    }

    void returnToDock() {
        if (!cell.equals(dock) && !status.equals("returning") && !status.equals("stranded")) {
            status = "returning";
            dockReturns++;
        }
    }

    void step(Model.Device device, VacuumRoute route, Map<String, Double> parameters) {
        if (!device.on() || device.failed() || status.equals("stranded") || status.equals("complete"))
            return;
        if (status.equals("charging")) {
            batteryWh = Math.min(model.batteryWh(), batteryWh + Math.max(10, device.watts() * .8) / 3600);
            if (batteryWh >= model.batteryWh())
                status = "docked";
            return;
        }
        double usage = device.watts() / 3600;
        if (batteryWh < usage) {
            status = cell.equals(dock) ? "charging" : "stranded";
            return;
        }
        if (status.equals("docked"))
            status = "cleaning";
        double returnReserve = pathLength() * model.cellMeters() / model.speedMetersPerSec() * usage + usage * 2;
        if (status.equals("cleaning") && (batteryWh <= returnReserve
                || batteryWh <= model.batteryWh() * model.returnAtPct() / 100))
            returnToDock();
        if (status.equals("cleaning") && cell.equals(dock) && batteryWh <= returnReserve) {
            status = "charging";
            return;
        }
        if (status.equals("cleaning")) {
            cleaned.add(cell);
            cleaningSeconds++;
        }
        energyWh += usage;
        batteryWh -= usage;
        moveBudget += model.speedMetersPerSec();
        while (moveBudget >= model.cellMeters() && (status.equals("cleaning") || status.equals("returning"))) {
            moveBudget -= model.cellMeters();
            if (status.equals("cleaning")) {
                Cell target = route
                        .target(new Grid(columns, rows, cell, dock, blocked, cleaned, reachable, parameters));
                if (target == null || cleaned.size() == reachable.size()) {
                    if (cell.equals(dock))
                        status = "complete";
                    else
                        returnToDock();
                } else if (!pathsToDock.containsKey(target)) {
                    collisions++;
                } else {
                    moveTowards(target);
                    cleaned.add(cell);
                }
            }
            if (status.equals("returning")) {
                cell = pathsToDock.get(cell);
                if (cell.equals(dock)) {
                    status = cleaned.size() == reachable.size() ? "complete" : "charging";
                    moveBudget = 0;
                }
            }
        }
    }

    double x() {
        return (cell.x() + .5) * model.cellMeters();
    }

    double z() {
        return (cell.z() + .5) * model.cellMeters();
    }

    String status() {
        return status;
    }

    double electricalWatts(Model.Device device) {
        if (!device.on() || device.failed())
            return 0;
        return switch (status) {
            case "complete", "stranded" -> 0;
            case "charging" -> Math.max(10, device.watts() * .8);
            default -> device.watts();
        };
    }

    VacuumState save() {
        return new VacuumState(cell, moveBudget, batteryWh, List.copyOf(cleaned), cleaningSeconds, energyWh,
                collisions, dockReturns, status);
    }

    VacuumReport report(String id) {
        return new VacuumReport(id, 100.0 * cleaned.size() / reachable.size(),
                cleaned.size() * model.cellMeters() * model.cellMeters(), cleaningSeconds, energyWh,
                collisions, dockReturns, 100 * batteryWh / model.batteryWh(), status);
    }

    private void restore(VacuumState previous) {
        cell = previous.cell();
        moveBudget = previous.moveBudget();
        batteryWh = previous.batteryWh();
        cleaned.addAll(previous.cleaned());
        cleaningSeconds = previous.cleaningSeconds();
        energyWh = previous.energyWh();
        collisions = previous.collisions();
        dockReturns = previous.dockReturns();
        status = previous.status();
    }

    private Set<Cell> blockedCells(RoomSpec room, List<Obstacle> obstacles) {
        var blockedCells = new LinkedHashSet<Cell>();
        var inRoom = obstacles.stream().filter(obstacle -> obstacle.roomId().equals(room.id())).toList();
        for (int z = 0; z < rows; z++) {
            for (int x = 0; x < columns; x++) {
                double centerX = (x + .5) * model.cellMeters();
                double centerZ = (z + .5) * model.cellMeters();
                for (Obstacle obstacle : inRoom) {
                    if (centerX >= obstacle.x() && centerX < obstacle.x() + obstacle.width()
                            && centerZ >= obstacle.z() && centerZ < obstacle.z() + obstacle.depth()) {
                        blockedCells.add(new Cell(x, z));
                        break;
                    }
                }
            }
        }
        return Set.copyOf(blockedCells);
    }

    private int pathLength() {
        int length = 0;
        for (Cell cursor = cell; !cursor.equals(dock); cursor = pathsToDock.get(cursor))
            length++;
        return length;
    }

    private void moveTowards(Cell target) {
        if (cell.equals(target))
            return;
        if (distance(cell, target) == 1) {
            cell = target;
            return;
        }
        cell = pathsFrom(target).get(cell);
    }

    static int distance(Cell a, Cell b) {
        return Math.abs(a.x() - b.x()) + Math.abs(a.z() - b.z());
    }

    private Map<Cell, Cell> pathsFrom(Cell origin) {
        var previous = new HashMap<Cell, Cell>();
        var queue = new ArrayDeque<Cell>();
        previous.put(origin, origin);
        queue.add(origin);
        while (!queue.isEmpty()) {
            Cell current = queue.remove();
            for (Cell next : neighbors(current)) {
                if (blocked.contains(next) || previous.putIfAbsent(next, current) != null)
                    continue;
                queue.add(next);
            }
        }
        return previous;
    }

    private List<Cell> neighbors(Cell current) {
        var neighbors = new ArrayList<Cell>(4);
        if (current.x() > 0)
            neighbors.add(new Cell(current.x() - 1, current.z()));
        if (current.x() + 1 < columns)
            neighbors.add(new Cell(current.x() + 1, current.z()));
        if (current.z() > 0)
            neighbors.add(new Cell(current.x(), current.z() - 1));
        if (current.z() + 1 < rows)
            neighbors.add(new Cell(current.x(), current.z() + 1));
        return neighbors;
    }
}
