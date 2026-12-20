package smarthome.render;

import smarthome.core.Model.*;
import java.util.*;

public final class Scene {
    public record Vec(float x, float y, float z) {
        public Vec add(Vec b) {
            return new Vec(x + b.x, y + b.y, z + b.z);
        }

        public Vec sub(Vec b) {
            return add(b.mul(-1));
        }

        public Vec mul(float k) {
            return new Vec(x * k, y * k, z * k);
        }

        public float dot(Vec b) {
            return x * b.x + y * b.y + z * b.z;
        }

        public Vec cross(Vec b) {
            return new Vec(y * b.z - z * b.y, z * b.x - x * b.z, x * b.y - y * b.x);
        }

        public Vec norm() {
            return mul(1 / (float) Math.sqrt(dot(this)));
        }
    }

    public record Box(Vec min, Vec max, Vec color, String id) {
    }

    public record Camera(Vec eye, Vec right, Vec up, Vec forward, float scale) {
        public Vec ray(float x, float y, float aspect) {
            return forward.add(right.mul(x * aspect * scale)).add(up.mul(y * scale)).norm();
        }
    }

    public record View(Camera camera, List<Box> boxes, Room room, List<Device> devices, String mode) {
    }

    private static Vec v(double x, double y, double z) {
        return new Vec((float) x, (float) y, (float) z);
    }

    private static void box(List<Box> b, double x, double y, double z, double w, double h, double d, Vec c, String id) {
        b.add(new Box(v(x, y, z), v(x + w, y + h, z + d), c, id));
    }

    public static View view(Snapshot s, String roomId, float yaw, float pitch, float zoom, String mode) {
        Room r = s.room(roomId);
        float w = (float) r.width(), d = (float) r.depth(), h = (float) r.height();
        List<Box> b = new ArrayList<>();
        box(b, -.1, -.15, -.1, w + .2, .15, d + .2, v(.48, .42, .34), null);
        box(b, 0, 0, -.12, w, h, .12, v(.72, .77, .82), null);
        box(b, -.12, 0, 0, .12, h, d, v(.65, .70, .74), null);
        List<Device> devices = s.devices().stream().filter(a -> a.room().equals(roomId)).toList();
        for (Device a : devices) {
            double x = a.x(), y = a.y(), z = a.z();
            Vec c = a.failed() ? v(.9, .2, .2) : switch (a.kind()) {
                case AC -> a.on() ? v(.55, .85, 1) : v(.86, .89, .93);
                case BULB -> a.on() ? v(1, .86, .35) : v(.6, .6, .55);
                case SOFA -> v(.21, .37, .43);
                case TABLE -> v(.56, .35, .20);
                case WINDOW -> v(.30, .64, .83);
                default -> v(.25, .75, .53);
            };
            switch (a.kind()) {
                case AC -> box(b, x - .48, y - .14, z - .16, .96, .28, .32, c, a.id());
                case SOFA -> {
                    box(b, x - .8, 0, z - .35, 1.6, .45, .7, c, a.id());
                    box(b, x - .8, .45, z + .21, 1.6, .5, .14, c, a.id());
                }
                case TABLE -> {
                    box(b, x - .55, .65, z - .4, 1.1, .12, .8, c, a.id());
                    for (int i : new int[] { -1, 1 })
                        for (int j : new int[] { -1, 1 })
                            box(b, x + i * .43 - .04, 0, z + j * .28 - .04, .08, .65, .08, c, a.id());
                }
                case WINDOW -> box(b, x - .5, y - .5, z - .035, 1, 1, .07, c, a.id());
                default -> box(b, x - .12, y - .12, z - .12, .24, .24, .24, c, a.id());
            }
        }
        Vec center = v(w * .5, h * .35, d * .5);
        float dist = Math.max(w, d) * 1.6f / zoom;
        Vec eye = center.add(v(Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist,
                Math.cos(yaw) * Math.cos(pitch) * dist));
        Vec forward = center.sub(eye).norm(), right = forward.cross(v(0, 1, 0)).norm(),
                up = right.cross(forward).norm();
        return new View(new Camera(eye, right, up, forward, .52f), List.copyOf(b), r, devices, mode);
    }

    public static float hit(Vec o, Vec ray, Box b) {
        float near = 0, far = 1e6f;
        float[] os = { o.x, o.y, o.z }, ds = { ray.x, ray.y, ray.z }, lo = { b.min.x, b.min.y, b.min.z },
                hi = { b.max.x, b.max.y, b.max.z };
        for (int i = 0; i < 3; i++) {
            if (Math.abs(ds[i]) < 1e-6) {
                if (os[i] < lo[i] || os[i] > hi[i])
                    return -1;
                continue;
            }
            float t0 = (lo[i] - os[i]) / ds[i], t1 = (hi[i] - os[i]) / ds[i];
            near = Math.max(near, Math.min(t0, t1));
            far = Math.min(far, Math.max(t0, t1));
            if (far < near)
                return -1;
        }
        return near;
    }

    public static String pick(View v, int px, int py, int w, int h) {
        Vec ray = v.camera.ray(2f * px / w - 1, 1 - 2f * py / h, (float) w / h);
        float best = 1e6f;
        String id = null;
        for (Box b : v.boxes) {
            float t = hit(v.camera.eye, ray, b);
            if (t >= 0 && t < best) {
                best = t;
                id = b.id;
            }
        }
        return id;
    }

    public static Vec floor(View v, int px, int py, int w, int h) {
        Vec ray = v.camera.ray(2f * px / w - 1, 1 - 2f * py / h, (float) w / h);
        float t = -v.camera.eye.y / ray.y;
        return t > 0 ? v.camera.eye.add(ray.mul(t)) : v(v.room.width() / 2, 0, v.room.depth() / 2);
    }
}
