package smarthome.web;

import static smarthome.web.Experiment.*;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import smarthome.core.Model;

/**
 * Simple indoor propagation model for sound and Wi-Fi. Both spread from their source with distance
 * and lose strength at every wall on the straight line; an open door or window weakens that loss.
 * Reflections, diffraction and frequency bands are left out.
 */
final class Signals {
    /** Level of a quiet room with nothing running. */
    private static final double BACKGROUND_DB = 28;
    static final double NO_WIFI_DBM = -100;

    private record Source(double x, double z, double db) {}
    private record Path(int walls, int openings, double meters, double soundWallDb) {}
    private record Route(double ax, double az, double bx, double bz) {}

    private final StudioWorld world;
    private final Definition definition;
    private final Map<Route, Path> paths = new HashMap<>();
    private final List<Source> sounds = new ArrayList<>();
    private final Map<String, Double> emitted = new HashMap<>();
    private final List<Source> routers = new ArrayList<>();

    Signals(StudioWorld world, Definition definition) {
        this.world = world;
        this.definition = definition;
    }

    /** Collects what is making noise or transmitting at this instant. */
    void update(Model.Snapshot snapshot, Map<String, VacuumMotion> vacuums, Map<String, String> audio) {
        sounds.clear();
        routers.clear();
        emitted.clear();
        for (Model.Device device : snapshot.devices()) {
            RoomSpec room = world.room(device.room());
            double x = room.x() + device.x(), z = room.y() + device.z();
            VacuumMotion vacuum = vacuums.get(device.id());
            double db = soundLevel(device, world.spec(device.id()),
                    vacuum == null ? null : vacuum.status(), "play".equals(audio.get(device.id())));
            emitted.put(device.id(), db);
            if (db > 0) sounds.add(new Source(x, z, db));
            if (device.kind() == Model.Kind.WIFI_ROUTER && device.on() && device.online() && !device.failed()) {
                routers.add(new Source(x, z, 0));
            }
        }
    }

    /** Sound level one metre from the device; everything that is switched on hums at least a little. */
    private static double soundLevel(Model.Device device, DeviceSpec spec, String vacuumStatus, boolean playing) {
        if (!device.on() || device.failed()) return 0;
        double volume = spec.volume() == null ? .6 : Math.clamp(spec.volume(), 0, 1);
        return switch (device.kind()) {
            case AC -> 38 + 14 * device.fan();
            case EXHAUST, FAN -> 36 + 18 * device.fan();
            case HEATER -> 26;
            case WINDOW -> 44;
            case VACUUM -> "cleaning".equals(vacuumStatus) || "returning".equals(vacuumStatus) ? 62 : 20;
            case SMART_SPEAKER -> playing ? 35 + 45 * volume : 18;
            case MUSIC_SYSTEM -> playing ? 40 + 45 * volume : 20;
            case BULB -> 18;
            case WIFI_ROUTER -> 22;
            default -> 12;
        };
    }

    double emittedDb(String deviceId) {
        return emitted.getOrDefault(deviceId, 0.0);
    }

    /** Combined level of all sources at a point, in world metres. */
    double noiseDb(double x, double z) {
        double energy = Math.pow(10, BACKGROUND_DB / 10);
        for (Source source : sounds) {
            Path path = path(source, x, z);
            double level = source.db() - 20 * Math.log10(Math.max(1, path.meters()))
                    - path.soundWallDb() - 2 * path.openings();
            energy += Math.pow(10, level / 10);
        }
        return tenth(10 * Math.log10(energy));
    }

    /** Strongest router signal at a point, in dBm. */
    double rssiDbm(double x, double z) {
        double best = NO_WIFI_DBM;
        for (Source router : routers) {
            Path path = path(router, x, z);
            best = Math.max(best, -38 - 22 * Math.log10(Math.max(1, path.meters()))
                    - 7 * path.walls() - path.openings());
        }
        return tenth(best);
    }

    private static double tenth(double value) {
        return Math.round(value * 10) / 10.0;
    }

    private Path path(Source source, double x, double z) {
        return paths.computeIfAbsent(new Route(source.x(), source.z(), x, z), this::trace);
    }

    private Path trace(Route route) {
        double meters = Math.hypot(route.bx() - route.ax(), route.bz() - route.az());
        int steps = Math.max(1, (int) Math.ceil(meters / .2));
        int walls = 0, openings = 0;
        double soundWallDb = 0;
        RoomSpec previous = roomAt(route.ax(), route.az());
        for (int step = 1; step <= steps; step++) {
            double x = route.ax() + (route.bx() - route.ax()) * step / steps;
            double z = route.az() + (route.bz() - route.az()) * step / steps;
            RoomSpec current = roomAt(x, z);
            if (current == previous) continue;
            if (open(previous, current, x, z)) openings++;
            else {
                walls++;
                soundWallDb += 22 + insulationDb(previous) + insulationDb(current);
            }
            previous = current;
        }
        return new Path(walls, openings, meters, soundWallDb);
    }

    /** What a room's insulation adds to (or takes from) the loss of its walls for sound; Wi-Fi is not affected. */
    private static double insulationDb(RoomSpec room) {
        if (room == null) return 0;
        return switch (room.soundInsulation() == null ? "normal" : room.soundInsulation()) {
            case "low" -> -6;
            case "high" -> 8;
            case "studio" -> 18;
            default -> 0;
        };
    }

    private RoomSpec roomAt(double x, double z) {
        for (RoomSpec room : definition.rooms()) {
            if (x >= room.x() && x < room.x() + room.width() && z >= room.y() && z < room.y() + room.height()) return room;
        }
        return null;
    }

    private boolean open(RoomSpec from, RoomSpec to, double x, double z) {
        for (Portal portal : definition.portals()) {
            if (portal.openFraction() <= 0) continue;
            boolean joins = connects(portal, from, to) || connects(portal, to, from);
            if (!joins) continue;
            RoomSpec owner = world.room(portal.roomId());
            boolean vertical = portal.wall().equals("east") || portal.wall().equals("west");
            double wall = switch (portal.wall()) {
                case "north" -> owner.y();
                case "south" -> owner.y() + owner.height();
                case "west" -> owner.x();
                default -> owner.x() + owner.width();
            };
            double start = (vertical ? owner.y() : owner.x()) + portal.offsetMeters();
            double along = vertical ? z : x;
            if (Math.abs((vertical ? x : z) - wall) <= .45
                    && along >= start - .15 && along <= start + portal.widthMeters() + .15) return true;
        }
        return false;
    }

    private static boolean connects(Portal portal, RoomSpec owner, RoomSpec other) {
        if (owner == null || !portal.roomId().equals(owner.id())) return false;
        return portal.targetRoomId() == null ? other == null
                : other != null && portal.targetRoomId().equals(other.id());
    }
}
