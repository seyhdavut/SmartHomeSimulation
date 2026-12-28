package smarthome.render;

import static smarthome.render.DollScene.*;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import smarthome.core.Model.Device;
import smarthome.core.Model.Kind;
import smarthome.core.Model.Mode;
import smarthome.core.Model.Room;
import smarthome.core.Model.Snapshot;
import smarthome.physics.Airflow;
import smarthome.physics.EnvironmentField;
import smarthome.render.Scene.Vec;

/** Turns one engine snapshot into a doll-house scene. All animation is a pure function of the clock. */
public final class HouseBuilder {
    /** Blueprint facts the engine snapshot does not carry. */
    public record Meta(String type, Double dockX, Double dockZ, String status, boolean playing, Double soundDb) {}

    /** Per-cell sound level (dB) and Wi-Fi strength (dBm) of one room, row major, x first. */
    public record Signals(int cols, int rows, float[] noise, float[] rssi) {}

    public record Portal(String type, String roomId, String targetRoomId, String wall,
                         double offsetMeters, double widthMeters, double openFraction) {}

    public record Obstacle(String roomId, double x, double z, double width, double depth) {}

    public record Input(Snapshot snapshot, Map<String, double[]> offsets, Map<String, Meta> devices,
                        List<Portal> portals, Map<String, Signals> signals, List<Obstacle> obstacles) {}

    /** World position and heading of a moving device, supplied by the caller's interpolation. */
    public record Pose(double x, double z, double heading) {}

    public record Options(float yaw, float pitch, float zoom, float aspect, double time, String room,
                          String selected, boolean heatmap, boolean airflow, String floor, boolean waves,
                          Map<String, Pose> poses) {}

    private static final Vec UP = v(0, 1, 0), X = v(1, 0, 0), Z = v(0, 0, 1);
    private static final Vec WHITE = v(.93, .94, .95), SHELL = v(.86, .88, .9), DARK = v(.2, .23, .27),
            STEEL = v(.6, .65, .7), WOOD = v(.72, .55, .38), WALL = v(.9, .89, .85), TRIM = v(.62, .6, .56),
            GLASS = v(.55, .78, .92), GREEN = v(.2, .8, .45), BLUE = v(.2, .55, .95), ORANGE = v(1, .52, .15),
            RED = v(.92, .22, .18), AMBER = v(1, .82, .4);

    private final DollScene scene = new DollScene();
    private final Input input;
    private final Options options;

    private HouseBuilder(Input input, Options options) {
        this.input = input;
        this.options = options;
    }

    public static DollScene build(Input input, Options options) {
        var builder = new HouseBuilder(input, options);
        builder.assemble();
        return builder.scene;
    }

    /** Room origin in the house; rooms without a blueprint position are lined up along x. */
    private static Map<String, double[]> layout(Input input) {
        var result = new LinkedHashMap<String, double[]>();
        double cursor = 0;
        for (Room room : input.snapshot().rooms()) {
            double[] offset = input.offsets() == null ? null : input.offsets().get(room.id());
            if (offset == null) {
                offset = new double[] {cursor, 0};
                cursor += room.width() + .6;
            }
            result.put(room.id(), offset);
        }
        return result;
    }

    private void assemble() {
        Snapshot snapshot = input.snapshot();
        Map<String, double[]> offsets = layout(input);
        List<Room> shown = snapshot.rooms().stream()
                .filter(room -> options.room() == null || options.room().equals(room.id())).toList();
        if (shown.isEmpty()) shown = snapshot.rooms();

        float x0 = Float.MAX_VALUE, z0 = Float.MAX_VALUE, x1 = -Float.MAX_VALUE, z1 = -Float.MAX_VALUE;
        for (Room room : shown) {
            double[] o = offsets.get(room.id());
            x0 = (float) Math.min(x0, o[0]);
            z0 = (float) Math.min(z0, o[1]);
            x1 = (float) Math.max(x1, o[0] + room.width());
            z1 = (float) Math.max(z1, o[1] + room.depth());
        }
        scene.camera = DollScene.orbit(x0, z0, x1, z1, options.yaw(), options.pitch(), options.zoom(), options.aspect());
        scene.daylight = (float) snapshot.environment().sunlight();
        scene.heatmap = options.heatmap();

        add(BOX, (x0 + x1) / 2, -.22, (z0 + z1) / 2, (x1 - x0) / 2 + .45, .05, (z1 - z0) / 2 + .45,
                v(.78, .8, .8), 0, null);
        for (Room room : shown) {
            double[] o = offsets.get(room.id());
            List<Device> devices = snapshot.devices().stream().filter(d -> d.room().equals(room.id())).toList();
            floor(room, o, devices);
            walls(room, o, shown, offsets);
            furniture(room, o);
            for (Device device : devices) device(room, o, device);
            if (options.airflow()) for (Device device : devices) particles(room, o, devices, device);
        }
    }

    private void floor(Room room, double[] o, List<Device> devices) {
        var grid = EnvironmentField.sample(room, devices, 0, input.snapshot().environment().outdoor());
        float[] temperatures = new float[grid.cells().size()];
        for (int i = 0; i < temperatures.length; i++) temperatures[i] = (float) grid.cells().get(i).tempC();
        int cols = grid.cols(), rows = grid.rows();
        if (options.floor() != null && !options.floor().equals("temp")) {
            // The shader colours 14..32; sound and Wi-Fi values are mapped onto that ramp.
            boolean sound = options.floor().equals("sound");
            Signals signals = input.signals() == null ? null : input.signals().get(room.id());
            float[] values = signals == null ? null : sound ? signals.noise() : signals.rssi();
            cols = values == null ? 1 : signals.cols();
            rows = values == null ? 1 : signals.rows();
            double low = sound ? 28 : -90, high = sound ? 80 : -35;
            temperatures = new float[cols * rows];
            for (int i = 0; i < temperatures.length; i++) {
                double value = values == null ? low : values[i];
                temperatures[i] = (float) (14 + 18 * Math.clamp((value - low) / (high - low), 0, 1));
            }
        }
        int index = scene.rooms.size();
        scene.rooms.add(new RoomArea(room.id(), (float) o[0], (float) o[1], (float) (o[0] + room.width()),
                (float) (o[1] + room.depth()), cols, rows, temperatures));
        scene.prims.add(new Prim(BOX, v(o[0] + room.width() / 2, -.08, o[1] + room.depth() / 2),
                v(room.width() / 2, .08, room.depth() / 2), X, UP, v(.87, .8, .7), HEAT_FLOOR, 1, 0, index, null));
    }

    private void walls(Room room, double[] o, List<Room> shown, Map<String, double[]> offsets) {
        String[] sides = {"north", "south", "west", "east"};
        for (String side : sides) {
            boolean alongX = side.equals("north") || side.equals("south");
            double length = alongX ? room.width() : room.depth();
            double fixed = switch (side) {
                case "north" -> o[1];
                case "south" -> o[1] + room.depth();
                case "west" -> o[0];
                default -> o[0] + room.width();
            };
            double outward = side.equals("north") || side.equals("west") ? -1 : 1;
            double eye = alongX ? scene.camera.eye().z() : scene.camera.eye().x();
            boolean front = (eye - fixed) * outward > 0;
            double probeX = alongX ? o[0] + length / 2 : fixed + outward * .35;
            double probeZ = alongX ? fixed + outward * .35 : o[1] + length / 2;
            boolean shared = shown.stream().anyMatch(other -> {
                double[] p = offsets.get(other.id());
                return !other.id().equals(room.id()) && probeX > p[0] && probeX < p[0] + other.width()
                        && probeZ > p[1] && probeZ < p[1] + other.depth();
            });
            double height = front ? .14 : shared ? .45 : Math.min(room.height(), 2.6) * .82;

            var openings = new ArrayList<Portal>();
            if (input.portals() != null) {
                for (Portal portal : input.portals()) {
                    if (portal.roomId().equals(room.id()) && portal.wall().equals(side)) openings.add(portal);
                }
            }
            openings.sort((a, b) -> Double.compare(a.offsetMeters(), b.offsetMeters()));
            double from = 0;
            for (Portal portal : openings) {
                double start = Math.clamp(portal.offsetMeters(), from, length);
                double end = Math.clamp(portal.offsetMeters() + portal.widthMeters(), start, length);
                wallPiece(alongX, o, fixed, outward, from, start, 0, height);
                portal(alongX, o, fixed, outward, start, end, height, portal);
                from = end;
            }
            wallPiece(alongX, o, fixed, outward, from, length, 0, height);
        }
    }

    private void wallPiece(boolean alongX, double[] o, double fixed, double outward, double from, double to,
                           double bottom, double top) {
        if (to - from < .02 || top - bottom < .02) return;
        double middle = (alongX ? o[0] : o[1]) + (from + to) / 2;
        double across = fixed + outward * .05;
        double cx = alongX ? middle : across, cz = alongX ? across : middle;
        double hx = alongX ? (to - from) / 2 : .05, hz = alongX ? .05 : (to - from) / 2;
        add(BOX, cx, (bottom + top) / 2, cz, hx, (top - bottom) / 2, hz, WALL, SHADOW_NONE, null);
        add(BOX, cx, top + .012, cz, hx + .004, .012, hz + .004, TRIM, SHADOW_NONE, null);
    }

    private static final int SHADOW_NONE = 0;

    private void portal(boolean alongX, double[] o, double fixed, double outward, double from, double to,
                        double height, Portal portal) {
        if (to - from < .05) return;
        Vec along = alongX ? X : Z, normal = alongX ? Z : X;
        double start = (alongX ? o[0] : o[1]) + from, width = to - from, across = fixed + outward * .05;
        Vec hinge = alongX ? v(start, 0, across) : v(across, 0, start);
        double open = Math.clamp(portal.openFraction(), 0, 1);
        switch (portal.type()) {
            case "door" -> {
                // The leaf swings into the room around the start jamb.
                double angle = open * Math.PI / 2;
                Vec direction = along.mul((float) Math.cos(angle)).add(normal.mul((float) (-outward * Math.sin(angle))));
                double leaf = Math.max(.14, Math.min(2.05, height));
                Vec center = hinge.add(direction.mul((float) (width / 2))).add(v(0, leaf / 2, 0));
                oriented(BOX, center, v(width / 2, leaf / 2, .025), direction, UP, WOOD, SHADOW, 1, 0, null);
            }
            case "window" -> {
                double sill = Math.min(.8, height);
                wallPiece(alongX, o, fixed, outward, from, to, 0, sill);
                if (height > 1) {
                    Vec center = hinge.add(along.mul((float) (width / 2))).add(v(0, (sill + height) / 2, 0));
                    oriented(BOX, center, v(width / 2 * (1 - .6 * open), (height - sill) / 2, .012), along, UP,
                            GLASS, TRANSLUCENT, .35f, .2f, null);
                    wallPiece(alongX, o, fixed, outward, from, to, height - .05, height);
                }
            }
            case "opening" -> { }
            default -> {
                wallPiece(alongX, o, fixed, outward, from, to, 0, Math.min(.25, height));
                if (height > .6) {
                    for (int i = 0; i < 4; i++) {
                        Vec center = hinge.add(along.mul((float) (width / 2))).add(v(0, .3 + i * .07, 0));
                        oriented(BOX, center, v(width / 2, .015, .03), along, UP, STEEL, SHADOW_NONE, 1, 0, null);
                    }
                }
                wallPiece(alongX, o, fixed, outward, from, to, Math.min(.6, height), height);
            }
        }
    }

    private void furniture(Room room, double[] o) {
        if (input.obstacles() == null) return;
        for (Obstacle item : input.obstacles()) {
            if (!item.roomId().equals(room.id())) continue;
            double cx = o[0] + item.x() + item.width() / 2, cz = o[1] + item.z() + item.depth() / 2;
            double hx = item.width() / 2, hz = item.depth() / 2;
            add(BOX, cx, .24, cz, hx, .18, hz, v(.46, .58, .66), SHADOW, null);
            add(BOX, cx, .45, cz, hx * .92, .04, hz * .92, v(.62, .73, .8), SHADOW, null);
            for (int i : new int[] {-1, 1}) {
                for (int j : new int[] {-1, 1}) {
                    add(CYLINDER, cx + i * hx * .85, .03, cz + j * hz * .85, .035, .04, .035, DARK, 0, null);
                }
            }
        }
    }

    /** Local frame of a device: right, up, forward. */
    private final class Frame {
        final Vec origin, right, front;
        final String id;
        final boolean offline;

        Frame(Vec origin, Vec front, String id, boolean offline) {
            this.origin = origin;
            this.front = front;
            this.right = UP.cross(front).norm();
            this.id = id;
            this.offline = offline;
        }

        Vec at(double r, double u, double f) {
            return origin.add(right.mul((float) r)).add(UP.mul((float) u)).add(front.mul((float) f));
        }

        Vec tone(Vec color) {
            if (!offline) return color;
            float grey = (color.x() + color.y() + color.z()) / 3;
            return new Vec((color.x() + 3 * grey) / 4, (color.y() + 3 * grey) / 4, (color.z() + 3 * grey) / 4);
        }

        void box(double r, double u, double f, double hr, double hu, double hf, Vec color) {
            oriented(BOX, at(r, u, f), v(hr, hu, hf), right, UP, tone(color), SHADOW, 1, 0, id);
        }

        void cylinder(double r, double u, double f, double radius, double half, Vec color) {
            oriented(CYLINDER, at(r, u, f), v(radius, half, radius), right, UP, tone(color), SHADOW, 1, 0, id);
        }

        /** Cylinder lying along the device's width. */
        void bar(double r, double u, double f, double radius, double half, Vec color) {
            oriented(CYLINDER, at(r, u, f), v(radius, half, radius), UP, right, tone(color), SHADOW, 1, 0, id);
        }

        /** Flat disc facing forward. */
        void disc(double r, double u, double f, double radius, Vec color) {
            oriented(CYLINDER, at(r, u, f), v(radius, .008, radius), right, front, tone(color), 0, 1, 0, id);
        }

        void ball(double r, double u, double f, double hr, double hu, double hf, Vec color) {
            oriented(ELLIPSOID, at(r, u, f), v(hr, hu, hf), right, UP, tone(color), SHADOW, 1, 0, id);
        }

        void glow(double r, double u, double f, double radius, Vec color) {
            oriented(ELLIPSOID, at(r, u, f), v(radius, radius, radius), right, UP, color, 0, 1, .9f, id);
        }

        /** Rotor in the vertical plane facing forward. */
        void rotor(double u, double f, double radius, double angle, int blades) {
            for (int i = 0; i < blades; i++) {
                double a = angle + i * Math.PI * 2 / blades;
                Vec radial = right.mul((float) Math.cos(a)).add(UP.mul((float) Math.sin(a)));
                Vec tangent = front.cross(radial).norm();
                oriented(ELLIPSOID, at(0, u, f).add(radial.mul((float) (radius * .52))),
                        v(radius * .48, radius * .2, .012), radial, tangent, tone(v(.33, .62, .82)), SHADOW, 1, 0, id);
            }
            disc(0, u, f + .016, radius * .17, DARK);
        }
    }

    private void device(Room room, double[] o, Device d) {
        Meta meta = input.devices() == null ? null : input.devices().get(d.id());
        String type = meta == null || meta.type() == null ? "" : meta.type();
        boolean active = d.on() && !d.failed() && d.online();
        double t = options.time();
        double x = o[0] + d.x(), z = o[1] + d.z();
        double[] inward = Airflow.facing(room, d);
        Vec front = v(inward[0], 0, inward[1]);
        double wallDistance = Math.min(Math.min(d.x(), room.width() - d.x()), Math.min(d.z(), room.depth() - d.z()));
        double top;
        // Where the model really stands; wall units are drawn flush against their wall.
        double anchorX = x, anchorZ = z;

        switch (d.kind()) {
            case AC -> {
                double shift = wallDistance < 1.2 ? wallDistance - .13 : 0;
                double y = Math.min(d.y(), Math.min(room.height(), 2.6) * .82 - .24);
                anchorX = x - inward[0] * shift;
                anchorZ = z - inward[1] * shift;
                var f = new Frame(v(anchorX, y, anchorZ), front, d.id(), !d.online());
                f.box(0, .02, 0, .48, .13, .11, WHITE);
                f.bar(0, .075, .045, .075, .48, WHITE);
                f.bar(0, -.04, .06, .06, .46, SHELL);
                f.box(0, -.11, .095, .42, .022, .02, DARK);
                double swing = active ? .75 + .45 * Math.sin(t * 1.6) : 0;
                Vec tilt = front.mul((float) Math.cos(swing)).add(UP.mul((float) -Math.sin(swing)));
                Vec normal = tilt.cross(f.right).norm();
                oriented(BOX, f.at(0, -.125, .11).add(tilt.mul(.055f)), v(.42, .007, .055), f.right, normal,
                        f.tone(v(.74, .82, .9)), SHADOW, 1, 0, d.id());
                for (int i = -3; i <= 3; i++) f.box(i * .11, .15, -.01, .04, .004, .08, STEEL);
                if (d.on()) f.glow(.38, -.01, .125, .018, d.failed() ? RED : d.mode() == Mode.HEAT ? ORANGE
                        : d.mode() == Mode.COOL ? BLUE : GREEN);
                top = y + .25;
            }
            case HEATER -> {
                var f = new Frame(v(x, 0, z), front, d.id(), !d.online());
                boolean warm = active && room.temperature() < d.target() + 1;
                Vec bars = warm ? v(1, .45 + .04 * Math.sin(t * 5), .22) : v(.8, .8, .82);
                for (int i = -3; i <= 3; i++) {
                    oriented(CYLINDER, f.at(i * .105, .34, 0), v(.042, .25, .055), f.right, UP, f.tone(bars), SHADOW, 1,
                            warm ? .45f : 0, d.id());
                }
                f.bar(0, .59, 0, .032, .38, SHELL);
                f.bar(0, .11, 0, .032, .38, SHELL);
                f.box(-.3, .04, 0, .025, .04, .09, DARK);
                f.box(.3, .04, 0, .025, .04, .09, DARK);
                f.cylinder(.41, .52, 0, .035, .05, DARK);
                if (warm) scene.lights.add(new Light(f.at(0, .4, .25), ORANGE, .25f));
                top = .75;
            }
            case BULB -> {
                double y = Math.min(room.height(), 2.6) * .82;
                var f = new Frame(v(x, y, z), front, d.id(), !d.online());
                f.cylinder(0, .19, 0, .012, .13, STEEL);
                f.cylinder(0, .035, 0, .13, .02, SHELL);
                oriented(CYLINDER, f.at(0, .06, 0), v(.07, .008, .07), X, UP, active ? v(1, .86, .45) : STEEL, 0, 1,
                        active ? 1 : 0, d.id());
                if (active) {
                    oriented(ELLIPSOID, f.at(0, -.01, 0), v(.12, .07, .12), X, UP, v(1, .9, .62), 0, 1, 1, d.id());
                    oriented(ELLIPSOID, f.at(0, -.02, 0), v(.24, .16, .24), X, UP, AMBER, TRANSLUCENT, .22f, 1, null);
                    scene.lights.add(new Light(f.at(0, -.25, 0), v(1, .82, .52), 1.5f));
                } else {
                    f.ball(0, -.01, 0, .12, .07, .12, v(.72, .72, .68));
                }
                top = y + .35;
            }
            case VACUUM -> top = vacuum(o, d, meta);
            case FAN -> {
                var f = new Frame(v(x, 0, z), front, d.id(), !d.online());
                f.cylinder(0, .025, 0, .2, .025, DARK);
                f.cylinder(0, .42, 0, .022, .4, STEEL);
                f.ball(0, .86, -.07, .09, .09, .11, SHELL);
                double spin = active ? t * (5 + 14 * d.fan()) : .4;
                f.rotor(.86, .05, .27, spin, 4);
                oriented(ANNULUS, f.at(0, .86, .08), v(.31, .01, .31), f.right, front, f.tone(DARK), 0, 1, .15f, d.id());
                oriented(ANNULUS, f.at(0, .86, .02), v(.3, .01, .3), f.right, front, f.tone(STEEL), 0, 1, 0, d.id());
                oriented(ANNULUS, f.at(0, .86, .085), v(.18, .01, .18), f.right, front, f.tone(STEEL), 0, 1, 0, d.id());
                for (int i = 0; i < 4; i++) {
                    double a = i * Math.PI / 4;
                    Vec radial = f.right.mul((float) Math.cos(a)).add(UP.mul((float) Math.sin(a)));
                    oriented(BOX, f.at(0, .86, .095), v(.3, .004, .004), radial, front.cross(radial).norm(),
                            f.tone(STEEL), 0, 1, 0, d.id());
                }
                top = 1.3;
            }
            case EXHAUST -> {
                double shift = wallDistance < 1 ? wallDistance - .06 : 0;
                double y = Math.min(1.45, room.height() - .4);
                anchorX = x - inward[0] * shift;
                anchorZ = z - inward[1] * shift;
                var f = new Frame(v(anchorX, y, anchorZ), front, d.id(), !d.online());
                f.box(0, 0, -.02, .27, .27, .04, SHELL);
                f.disc(0, 0, .025, .22, DARK);
                f.rotor(0, .05, .2, active ? t * (6 + 16 * d.fan()) : .3, 5);
                oriented(ANNULUS, f.at(0, 0, .075), v(.24, .01, .24), f.right, front, f.tone(WHITE), 0, 1, 0, d.id());
                for (int i = -2; i <= 2; i++) f.box(0, i * .08, .085, .22, .004, .004, WHITE);
                if (active) f.glow(.22, -.22, .03, .018, GREEN);
                top = y + .4;
            }
            case WINDOW -> {
                double shift = wallDistance < 1 ? wallDistance - .04 : 0;
                anchorX = x - inward[0] * shift;
                anchorZ = z - inward[1] * shift;
                top = window(room, d, type, anchorX, anchorZ, front);
            }
            case SMART_SPEAKER -> {
                var f = new Frame(v(x, 0, z), front, d.id(), !d.online());
                boolean playing = active && meta != null && meta.playing();
                f.cylinder(0, .2, 0, .14, .2, v(.26, .3, .36));
                for (int i = 0; i < 4; i++) oriented(ANNULUS, f.at(0, .08 + i * .06, 0), v(.144, .002, .144), X, UP,
                        f.tone(STEEL), 0, 1, 0, d.id());
                f.cylinder(0, .408, 0, .13, .008, DARK);
                oriented(ANNULUS, f.at(0, .42, 0), v(.11, .002, .11), X, UP, playing ? v(.3, .75, 1)
                        : active ? BLUE : STEEL, 0, 1, active ? 1 : 0, param(.75f), d.id());
                top = .6;
            }
            case MUSIC_SYSTEM -> {
                var f = new Frame(v(x, 0, z), front, d.id(), !d.online());
                boolean playing = active && meta != null && meta.playing();
                double beat = playing ? .008 * Math.max(0, Math.sin(t * 12)) : 0;
                f.box(0, .11, 0, .2, .11, .15, DARK);
                f.disc(-.08, .12, .16, .04, STEEL);
                f.box(.07, .14, .152, .08, .025, .004, playing ? GREEN : v(.35, .4, .45));
                for (int side : new int[] {-1, 1}) {
                    f.box(side * .36, .3, 0, .11, .3, .12, v(.5, .34, .22));
                    f.disc(side * .36, .4, .13 + beat, .055, DARK);
                    f.disc(side * .36, .4, .14 + beat, .022, STEEL);
                    f.disc(side * .36, .18, .13 + beat, .082, DARK);
                    f.disc(side * .36, .18, .14 + beat, .03, STEEL);
                }
                top = .75;
            }
            case WIFI_ROUTER -> {
                var f = new Frame(v(x, 0, z), front, d.id(), !d.online());
                f.box(0, .06, 0, .22, .04, .14, DARK);
                f.box(0, .11, 0, .2, .01, .12, WHITE);
                for (int side : new int[] {-1, 0, 1}) f.cylinder(side * .17, .25, -.11, .014, .15, DARK);
                for (int i = 0; i < 4; i++) {
                    boolean lit = active && Math.sin(t * 5 + i * 2) > -.6;
                    f.glow(-.09 + i * .06, .06, .145, .012, d.failed() ? RED : lit ? GREEN : STEEL);
                }
                if (options.waves() && active) rings(v(x, .34, z), t, .35, 5, .75, 4, v(.08, .72, .65), .03);
                top = .45;
            }
            default -> top = sensor(d, type, x, z, front, active);
        }

        double db = meta == null || meta.soundDb() == null ? 0 : meta.soundDb();
        if (options.waves() && active && db > 0) {
            // Size, opacity and speed of the sound rings follow the emitted level.
            double k = Math.clamp((db - 10) / 70, 0, 1);
            double height = d.kind() == Kind.SMART_SPEAKER || d.kind() == Kind.MUSIC_SYSTEM ? .32 : .1;
            Pose pose = d.kind() == Kind.VACUUM && options.poses() != null ? options.poses().get(d.id()) : null;
            rings(v(pose == null ? anchorX : pose.x(), height, pose == null ? anchorZ : pose.z()), t, .25 + k * .6,
                    k * k * 2.6 + .2, .08 + k * k * .75, 3, v(.55, .36, .96), .035);
        }

        if (d.failed() && Math.sin(t * 6) > -.3) {
            oriented(ELLIPSOID, v(anchorX, top + .12, anchorZ), v(.07, .07, .07), X, UP, RED, 0, 1, 1, d.id());
        }
        if (d.id().equals(options.selected())) {
            Pose pose = d.kind() == Kind.VACUUM && options.poses() != null ? options.poses().get(d.id()) : null;
            double sx = pose == null ? anchorX : pose.x(), sz = pose == null ? anchorZ : pose.z();
            double pulse = .42 + .04 * Math.sin(t * 5);
            oriented(ANNULUS, v(sx, .02, sz), v(pulse, .002, pulse), X, UP, v(.05, .5, 1), 0, 1, 1, param(.82f), null);
            oriented(ELLIPSOID, v(sx, top + .28 + .04 * Math.sin(t * 4), sz), v(.06, .1, .06), X, UP, v(.05, .5, 1),
                    0, 1, .8f, d.id());
        }
    }

    /** Flat rings spreading from a point. */
    private void rings(Vec center, double t, double speed, double reach, double opacity, int count, Vec color,
                       double thickness) {
        for (int i = 0; i < count; i++) {
            double p = (t * speed + i / (double) count) % 1;
            double radius = .15 + p * reach;
            oriented(ANNULUS, center, v(radius, .002, radius), X, UP, color, TRANSLUCENT,
                    (float) (opacity * (1 - p)), 1, param((float) Math.max(0, 1 - thickness / radius)), null);
        }
    }

    private double vacuum(double[] o, Device d, Meta meta) {
        double t = options.time();
        String status = meta == null || meta.status() == null ? "" : meta.status();
        double dockX = o[0] + (meta != null && meta.dockX() != null ? meta.dockX() : d.x());
        double dockZ = o[1] + (meta != null && meta.dockZ() != null ? meta.dockZ() : d.z());
        var dock = new Frame(v(dockX, 0, dockZ), Z, d.id(), !d.online());
        dock.box(0, .012, 0, .16, .012, .19, v(.55, .6, .66));
        dock.box(0, .1, -.2, .14, .1, .035, DARK);
        dock.glow(0, .16, -.16, .016, status.equals("charging") && Math.sin(t * 4) > 0 ? AMBER : GREEN);

        Pose pose = options.poses() == null ? null : options.poses().get(d.id());
        double x = pose == null ? o[0] + d.x() : pose.x(), z = pose == null ? o[1] + d.z() : pose.z();
        double heading = pose == null ? 0 : pose.heading();
        boolean working = d.on() && !d.failed() && (status.equals("cleaning") || status.equals("returning"));
        var f = new Frame(v(x, 0, z), v(Math.sin(heading), 0, Math.cos(heading)), d.id(), !d.online());
        f.cylinder(0, .065, 0, .19, .045, v(.22, .26, .32));
        f.cylinder(0, .115, 0, .165, .008, v(.82, .85, .89));
        f.cylinder(0, .14, -.02, .058, .02, DARK);
        f.cylinder(0, .17, -.02, .045, .012, v(.35, .42, .5));
        f.box(0, .07, .185, .11, .025, .012, v(.1, .12, .15));
        f.glow(0, .132, .115, .022, d.failed() || status.equals("stranded") ? RED : status.equals("returning") ? ORANGE
                : status.equals("charging") ? AMBER : working ? BLUE : GREEN);
        double spin = working ? t * 12 : .5;
        for (int side : new int[] {-1, 1}) {
            Vec hub = f.at(side * .15, .018, .13);
            for (int i = 0; i < 3; i++) {
                double a = side * spin + i * Math.PI * 2 / 3;
                Vec arm = v(Math.cos(a), 0, Math.sin(a));
                oriented(BOX, hub.add(arm.mul(.045f)), v(.05, .004, .006), arm, UP, v(.95, .55, .15), 0, 1, 0, d.id());
            }
        }
        return .3;
    }

    private double window(Room room, Device d, String type, double x, double z, Vec front) {
        double y = Math.min(1.25, room.height() - .7);
        var f = new Frame(v(x, y, z), front, d.id(), !d.online());
        boolean open = d.on() && !d.failed();
        if (type.equals("motorized_vent")) {
            f.box(0, .24, 0, .36, .025, .05, SHELL);
            f.box(0, -.24, 0, .36, .025, .05, SHELL);
            f.box(-.35, 0, 0, .02, .24, .05, SHELL);
            f.box(.35, 0, 0, .02, .24, .05, SHELL);
            double tilt = open ? 1.1 : .12;
            Vec slat = front.mul((float) Math.sin(tilt)).add(UP.mul((float) Math.cos(tilt)));
            for (int i = -2; i <= 2; i++) {
                oriented(BOX, f.at(0, i * .09, 0), v(.33, .042, .006), f.right, slat, f.tone(STEEL), SHADOW, 1, 0, d.id());
            }
        } else {
            f.box(0, .5, 0, .55, .035, .045, WHITE);
            f.box(0, -.5, .02, .6, .035, .08, WHITE);
            f.box(-.52, 0, 0, .03, .5, .045, WHITE);
            f.box(.52, 0, 0, .03, .5, .045, WHITE);
            oriented(BOX, f.at(-.25, 0, 0), v(.24, .47, .008), f.right, UP, GLASS, TRANSLUCENT, .4f, .25f, d.id());
            double angle = open ? 1.0 : 0;
            Vec along = f.right.mul((float) -Math.cos(angle)).add(front.mul((float) Math.sin(angle)));
            Vec hinge = f.at(.49, 0, .02);
            Vec centre = hinge.add(along.mul(.245f));
            oriented(BOX, centre, v(.24, .47, .008), along, UP, GLASS, TRANSLUCENT, .42f, .25f, d.id());
            for (double edge : new double[] {.46, -.46}) {
                oriented(BOX, centre.add(v(0, edge, 0)), v(.245, .022, .018), along, UP, f.tone(v(.7, .75, .8)),
                        SHADOW, 1, 0, d.id());
            }
            oriented(BOX, hinge.add(along.mul(.47f)), v(.022, .47, .018), along, UP, f.tone(v(.7, .75, .8)),
                    SHADOW, 1, 0, d.id());
        }
        return y + .55;
    }

    private double sensor(Device d, String type, double x, double z, Vec front, boolean active) {
        double t = options.time();
        if (type.isEmpty()) {
            type = switch (d.kind()) {
                case SOUND_METER -> "sound_meter";
                case HUMIDITY_SENSOR -> "hygrometer";
                case CO2_SENSOR -> "co2_sensor";
                case SOFA, TABLE -> "furniture";
                default -> "thermistor";
            };
        }
        if (type.equals("furniture")) {
            add(BOX, x, .3, z, d.kind() == Kind.SOFA ? .8 : .55, .28, .4, v(.46, .58, .66), SHADOW, d.id());
            return .65;
        }
        double y = Math.max(.6, Math.min(d.y() < .6 ? 1.0 : d.y(), 1.4));
        var f = new Frame(v(x, y, z), front, d.id(), !d.online());
        f.cylinder(0, -y + .015, 0, .09, .015, STEEL);
        f.cylinder(0, -y / 2, 0, .012, y / 2 - .05, STEEL);
        switch (type) {
            case "sound_meter" -> {
                f.box(0, .04, 0, .09, .15, .035, AMBER);
                f.box(0, .08, .038, .065, .055, .004, DARK);
                for (int i = 0; i < 4; i++) {
                    double bar = active ? .012 + .03 * Math.abs(Math.sin(t * 6 + i)) : .008;
                    f.box(-.036 + i * .024, .08, .044, .008, bar, .003, GREEN);
                }
                f.cylinder(0, .235, 0, .025, .045, STEEL);
                f.ball(0, .32, 0, .06, .06, .06, DARK);
            }
            case "thermistor" -> {
                f.box(0, .03, 0, .075, .14, .03, WHITE);
                f.box(0, .06, .034, .012, .085, .004, RED);
                f.disc(0, -.045, .036, .032, RED);
                for (int i = 0; i < 4; i++) f.box(.04, .005 + i * .035, .034, .015, .003, .003, DARK);
            }
            case "hygrometer" -> {
                f.box(0, .03, 0, .11, .12, .03, WHITE);
                f.disc(0, .01, .036, .045, BLUE);
                oriented(BOX, f.at(0, .045, .038), v(.03, .03, .006), f.right.add(UP).norm(),
                        UP.sub(f.right).norm(), BLUE, 0, 1, 0, d.id());
            }
            case "co2_sensor" -> {
                f.box(0, .03, 0, .14, .11, .05, WHITE);
                f.box(-.025, .06, .053, .085, .04, .004, active ? v(.3, .85, .55) : DARK);
                for (int i = -2; i <= 2; i++) f.box(i * .045, -.04, .053, .012, .022, .004, DARK);
            }
            case "occupancy_radar" -> {
                f.cylinder(0, .01, 0, .12, .025, SHELL);
                f.ball(0, .05, 0, .09, .075, .09, v(.95, .96, .98));
                f.glow(0, .06, .08, .016, RED);
                if (active) {
                    double p = (t * .6) % 1;
                    double radius = .15 + p * .6;
                    oriented(ANNULUS, f.at(0, .03, 0), v(radius, .002, radius), X, UP, v(.6, .35, .95), TRANSLUCENT,
                            (float) (.8 * (1 - p)), 1, param(1 - .04f / (float) radius), null);
                }
            }
            case "power_meter" -> {
                f.box(0, .04, 0, .11, .14, .05, v(.95, .78, .25));
                f.disc(0, .08, .055, .06, WHITE);
                double a = active ? t * 2.5 : 1;
                Vec hand = f.right.mul((float) Math.cos(a)).add(UP.mul((float) Math.sin(a)));
                oriented(BOX, f.at(0, .08, .067).add(hand.mul(.022f)), v(.028, .004, .003), hand,
                        front.cross(hand).norm(), RED, 0, 1, 0, d.id());
                f.box(0, -.05, .055, .07, .018, .004, DARK);
            }
            case "lux_sensor" -> {
                f.cylinder(0, 0, 0, .075, .035, DARK);
                f.ball(0, .055, 0, .06, .05, .06, AMBER);
                for (int i = 0; i < 8; i++) {
                    double a = i * Math.PI / 4;
                    Vec ray = v(Math.cos(a), 0, Math.sin(a));
                    oriented(BOX, f.at(0, .045, 0).add(ray.mul(.11f)), v(.028, .005, .005), ray, UP, AMBER, 0, 1, .6f, d.id());
                }
            }
            case "airflow_probe" -> {
                f.cylinder(0, .06, 0, .014, .08, DARK);
                double spin = active ? t * 6 : 0;
                for (int i = 0; i < 3; i++) {
                    double a = spin + i * Math.PI * 2 / 3;
                    Vec arm = v(Math.cos(a), 0, Math.sin(a));
                    oriented(BOX, f.at(0, .13, 0).add(arm.mul(.07f)), v(.07, .005, .005), arm, UP, f.tone(STEEL), 0, 1, 0, d.id());
                    oriented(ELLIPSOID, f.at(0, .13, 0).add(arm.mul(.15f)), v(.04, .04, .04), arm, UP,
                            f.tone(ORANGE), SHADOW, 1, 0, d.id());
                }
            }
            default -> {
                f.ball(0, .03, 0, .09, .09, .09, WHITE);
                f.glow(0, .03, .09, .018, active ? GREEN : STEEL);
            }
        }
        return y + .25;
    }

    /** Stateless tracer particles; colour tells whether the air is warmer or colder than the room. */
    private void particles(Room room, double[] o, List<Device> devices, Device d) {
        if (!d.on() || d.failed() || !d.online()) return;
        double t = options.time();
        double[] n = Airflow.facing(room, d);
        double top = Math.min(room.height(), 2.6) * .82 - .24;
        if (d.kind() == Kind.AC || d.kind() == Kind.FAN) {
            double fan = Math.max(.1, d.fan());
            double reach = Math.min(1.2 + 3.2 * fan, Math.abs(n[0]) > 0 ? room.width() : room.depth());
            int count = (int) (50 + 90 * fan);
            for (int i = 0; i < count; i++) {
                double p = fraction(t * (.35 + .9 * fan) / (reach * .55) + hash(i, 1));
                double along = .18 + p * reach;
                double across = (hash(i, 2) - .5) * 2 * (.1 + .24 * along);
                across += .05 * Math.sin(t * 3 + i);
                double x = d.x() + n[0] * along + n[1] * across, z = d.z() + n[1] * along - n[0] * across;
                if (x < .05 || z < .05 || x > room.width() - .05 || z > room.depth() - .05) continue;
                double y = d.kind() == Kind.AC
                        ? Math.min(d.y(), top) - .15 - 1.1 * p * p + (hash(i, 3) - .5) * .3 * p
                        : .86 + (hash(i, 3) - .5) * (.2 + .6 * p);
                double delta = Airflow.sample(room, devices, x, z).temperature() - room.temperature();
                // Supply air is strongest at the outlet and mixes with the room along the jet.
                if (d.kind() == Kind.AC && d.mode() != Mode.FAN) {
                    delta = (d.mode() == Mode.COOL ? -1 : 1) * (2.2 + 2 * fan) * (1 - .45 * p);
                }
                particle(o[0] + x, Math.max(.12, y), o[1] + z, airColor(delta), 1 - .65 * p);
            }
        } else if (d.kind() == Kind.HEATER && room.temperature() < d.target() + 1) {
            for (int i = 0; i < 40; i++) {
                double p = fraction(t * .35 + hash(i, 1));
                double x = d.x() + (hash(i, 2) - .5) * (.65 + .6 * p) + .06 * Math.sin(t * 2 + i);
                double z = d.z() + (hash(i, 3) - .5) * (.15 + .7 * p);
                particle(o[0] + x, .65 + p * 1.25, o[1] + z, airColor(4.5 - 3 * p), 1 - p);
            }
        } else if (d.kind() == Kind.WINDOW) {
            double delta = Math.clamp(input.snapshot().environment().outdoor() - room.temperature(), -5, 5);
            for (int i = 0; i < 36; i++) {
                double p = fraction(t * .25 + hash(i, 1));
                double along = .1 + p * 1.6, across = (hash(i, 2) - .5) * (.8 + p);
                double x = d.x() + n[0] * along + n[1] * across, z = d.z() + n[1] * along - n[0] * across;
                if (x < .05 || z < .05 || x > room.width() - .05 || z > room.depth() - .05) continue;
                particle(o[0] + x, 1.15 + (hash(i, 3) - .5) * .7 - .5 * p * p, o[1] + z, airColor(delta), 1 - p);
            }
        } else if (d.kind() == Kind.EXHAUST) {
            double y = Math.min(1.45, room.height() - .4);
            for (int i = 0; i < 36; i++) {
                double p = fraction(t * .4 + hash(i, 1));
                double away = (1 - p) * 1.5, across = (hash(i, 2) - .5) * 1.4 * (1 - p);
                double x = d.x() + n[0] * away + n[1] * across, z = d.z() + n[1] * away - n[0] * across;
                if (x < .02 || z < .02 || x > room.width() - .02 || z > room.depth() - .02) continue;
                particle(o[0] + x, y + (hash(i, 3) - .5) * (1 - p), o[1] + z, airColor(0), .25 + .6 * p);
            }
        }
    }

    private void particle(double x, double y, double z, Vec color, double strength) {
        double radius = .024 + .026 * strength;
        oriented(ELLIPSOID, v(x, y, z), v(radius, radius, radius), X, UP, color, TRANSLUCENT,
                (float) (.45 + .5 * strength), .9f, null);
    }

    private static Vec airColor(double delta) {
        Vec neutral = v(.42, .68, .7);
        Vec end = delta < 0 ? v(.05, .35, 1) : v(1, .24, .05);
        float k = (float) Math.min(1, Math.abs(delta) / 3);
        return neutral.add(end.sub(neutral).mul(k));
    }

    private static double fraction(double value) {
        return value - Math.floor(value);
    }

    private static double hash(int index, int salt) {
        return fraction(Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453);
    }

    /** Readability helper for the inner radius of an annulus. */
    private static float param(float inner) {
        return inner;
    }

    private void add(int shape, double x, double y, double z, double hx, double hy, double hz, Vec color,
                     int flags, String id) {
        scene.prims.add(new Prim(shape, v(x, y, z), v(hx, hy, hz), X, UP, color, flags, 1, 0, 0, id));
    }

    private void oriented(int shape, Vec center, Vec half, Vec ax, Vec ay, Vec color, int flags, float alpha,
                          float emissive, String id) {
        oriented(shape, center, half, ax, ay, color, flags, alpha, emissive, shape == ANNULUS ? .9f : 0, id);
    }

    private void oriented(int shape, Vec center, Vec half, Vec ax, Vec ay, Vec color, int flags, float alpha,
                          float emissive, float inner, String id) {
        scene.prims.add(new Prim(shape, center, half, ax, ay, color, flags, alpha, emissive, inner, id));
    }
}
