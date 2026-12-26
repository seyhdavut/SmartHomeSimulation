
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
    private static final Set<String> FLOOR_OBJECTS = Set.of("radiant_heater", "smart_speaker", "music_system");
    private final VacuumSpec model;
    private final int columns;
    private final int rows;
    private final Cell dock;
    private final Set<Cell> blocked;
    private final Map<Cell, Cell> pathsToDock;
    private final List<Cell> reachable;
    /** Rooms the vacuum may enter, home first; they are cleaned in this order. */
    private final List<RoomSpec> allowed = new ArrayList<>();
    private final List<Portal> doors;
    private final RoomSpec home;
    private final double originX;
    private final double originZ;
    private final Set<Cell> cleaned = new LinkedHashSet<>();
    private Cell cell;
    private double moveBudget;
    private double batteryWh;
    private long cleaningSeconds;
    private double energyWh;
    private int collisions;
    private int dockReturns;
    private String status;

    VacuumMotion(StudioWorld world, Definition definition, DeviceSpec device, VacuumSpec model, VacuumState previous) {
        this.model = model;
        home = world.room(device.roomId());
        allowed.add(home);
        if (device.rooms() != null) {
            for (String id : device.rooms()) {
                RoomSpec room = world.room(id);
                if (room != null && !allowed.contains(room)) allowed.add(room);
            }
        }
        doors = definition.portals().stream().filter(portal -> portal.type().equals("door")
                && portal.targetRoomId() != null && portal.openFraction() > 0).toList();
        originX = allowed.stream().mapToDouble(RoomSpec::x).min().orElseThrow();
        originZ = allowed.stream().mapToDouble(RoomSpec::y).min().orElseThrow();
        double maxX = allowed.stream().mapToDouble(room -> room.x() + room.width()).max().orElseThrow();
        double maxZ = allowed.stream().mapToDouble(room -> room.y() + room.height()).max().orElseThrow();
        columns = Math.max(1, (int) Math.floor((maxX - originX) / model.cellMeters()));
        rows = Math.max(1, (int) Math.floor((maxZ - originZ) / model.cellMeters()));
        dock = new Cell(Math.clamp((int) ((device.x() - originX) / model.cellMeters()), 0, columns - 1),
                Math.clamp((int) ((device.y() - originZ) / model.cellMeters()), 0, rows - 1));
        blocked = blockedCells(definition, device);
        if (blocked.contains(dock)) throw new IllegalArgumentException("Vacuum dock is inside an obstacle: " + device.id());
        pathsToDock = pathsFrom(dock);
        reachable = pathsToDock.keySet().stream().sorted(Comparator.comparingInt(Cell::z).thenComparingInt(Cell::x)).toList();
        cell = dock;
        batteryWh = model.batteryWh();
        status = "docked";
        if (previous != null) restore(previous);
    }

    void returnToDock() {
        if (!cell.equals(dock) && !status.equals("returning") && !status.equals("stranded")) {
            status = "returning";
            dockReturns++;
        }
    }

    void step(Model.Device device, VacuumRoute route, Map<String, Double> parameters) {
        if (!device.on() || device.failed() || status.equals("stranded") || status.equals("complete")) return;
        if (status.equals("charging")) {
            batteryWh = Math.min(model.batteryWh(), batteryWh + Math.max(10, device.watts() * .8) / 3600);
            if (batteryWh >= model.batteryWh()) status = "docked";
            return;
        }
        double usage = device.watts() / 3600;
        if (batteryWh < usage) {
            status = cell.equals(dock) ? "charging" : "stranded";
            return;
        }
        if (status.equals("docked")) status = "cleaning";
        double returnReserve = pathLength() * model.cellMeters() / model.speedMetersPerSec() * usage + usage * 2;
        if (status.equals("cleaning") && (batteryWh <= returnReserve
                || batteryWh <= model.batteryWh() * model.returnAtPct() / 100)) returnToDock();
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
                Cell target = route.target(new Grid(columns, rows, cell, dock, blocked, cleaned, currentRoomCells(),
                        parameters));
                if (target == null || cleaned.size() == reachable.size()) {
                    if (cell.equals(dock)) status = "complete";
                    else returnToDock();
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

    /** Position relative to the home room, which may lie outside it while visiting another room. */
    double x() { return originX + (cell.x() + .5) * model.cellMeters() - home.x(); }
    double z() { return originZ + (cell.z() + .5) * model.cellMeters() - home.y(); }
    String status() { return status; }

    double electricalWatts(Model.Device device) {
        if (!device.on() || device.failed()) return 0;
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
        // A door closed or an object added since the checkpoint may have cut the old position off.
        if (!pathsToDock.containsKey(cell)) cell = dock;
        cleaned.retainAll(pathsToDock.keySet());
    }

    /** The first allowed room that still has dirty cells, so rooms are finished one after another. */
    private List<Cell> currentRoomCells() {
        for (RoomSpec room : allowed) {
            var cells = reachable.stream().filter(candidate -> roomAt(candidate) == room).toList();
            if (!cleaned.containsAll(cells)) return cells;
        }
        return reachable;
    }

    private RoomSpec roomAt(Cell candidate) {
        double x = originX + (candidate.x() + .5) * model.cellMeters();
        double z = originZ + (candidate.z() + .5) * model.cellMeters();
        for (RoomSpec room : allowed) {
            if (x >= room.x() && x < room.x() + room.width() && z >= room.y() && z < room.y() + room.height()) return room;
        }
        return null;
    }

    /** Walls separate rooms; the only way across is through an open door. */
    private boolean passable(Cell from, Cell to) {
        RoomSpec a = roomAt(from);
        RoomSpec b = roomAt(to);
        if (a == b) return true;
        boolean sideways = from.z() == to.z();
        double along = sideways ? originZ + (from.z() + .5) * model.cellMeters()
                : originX + (from.x() + .5) * model.cellMeters();
        for (Portal door : doors) {
            boolean joins = door.roomId().equals(a.id()) && door.targetRoomId().equals(b.id())
                    || door.roomId().equals(b.id()) && door.targetRoomId().equals(a.id());
            if (!joins || sideways != (door.wall().equals("east") || door.wall().equals("west"))) continue;
            RoomSpec owner = door.roomId().equals(a.id()) ? a : b;
            double start = (sideways ? owner.y() : owner.x()) + door.offsetMeters();
            if (along >= start && along <= start + door.widthMeters()) return true;
        }
        return false;
    }

    /** Cells outside the allowed rooms, drawn obstacles, and objects standing on the floor. */
    private Set<Cell> blockedCells(Definition definition, DeviceSpec vacuum) {
        var blockedCells = new LinkedHashSet<Cell>();
        var objects = definition.devices().stream().filter(device -> FLOOR_OBJECTS.contains(device.type())).toList();
        for (int z = 0; z < rows; z++) {
            for (int x = 0; x < columns; x++) {
                var candidate = new Cell(x, z);
                RoomSpec room = roomAt(candidate);
                if (room == null) {
                    blockedCells.add(candidate);
                    continue;
                }
                double worldX = originX + (x + .5) * model.cellMeters();
                double worldZ = originZ + (z + .5) * model.cellMeters();
                double localX = worldX - room.x();
                double localZ = worldZ - room.y();
                boolean obstacle = definition.pipeline().obstacles().stream().anyMatch(item -> item.roomId().equals(room.id())
                        && localX >= item.x() && localX < item.x() + item.width()
                        && localZ >= item.z() && localZ < item.z() + item.depth());
                boolean object = !candidate.equals(dock)
                        && objects.stream().anyMatch(item -> Math.hypot(item.x() - worldX, item.y() - worldZ) < .3);
                if (obstacle || object) blockedCells.add(candidate);
            }
        }
        return Set.copyOf(blockedCells);
    }

    private int pathLength() {
        int length = 0;
        for (Cell cursor = cell; !cursor.equals(dock); cursor = pathsToDock.get(cursor)) length++;
        return length;
    }

    private void moveTowards(Cell target) {
        if (cell.equals(target)) return;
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
                if (blocked.contains(next) || !passable(current, next)
                        || previous.putIfAbsent(next, current) != null) continue;
                queue.add(next);
            }
        }
        return previous;
    }

    private List<Cell> neighbors(Cell current) {
        var neighbors = new ArrayList<Cell>(4);
        if (current.x() > 0) neighbors.add(new Cell(current.x() - 1, current.z()));
        if (current.x() + 1 < columns) neighbors.add(new Cell(current.x() + 1, current.z()));
        if (current.z() > 0) neighbors.add(new Cell(current.x(), current.z() - 1));
        if (current.z() + 1 < rows) neighbors.add(new Cell(current.x(), current.z() + 1));
        return neighbors;
    }
}
