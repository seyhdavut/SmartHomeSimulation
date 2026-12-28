package smarthome.render;

import java.util.ArrayList;
import java.util.List;
import smarthome.render.Scene.Vec;

/** Renderer input made of oriented primitives, plus the orbit camera and device picking. */
public final class DollScene {
    public static final int BOX = 0, ELLIPSOID = 1, CYLINDER = 2, ANNULUS = 3;
    public static final int SHADOW = 1, TRANSLUCENT = 2, HEAT_FLOOR = 4;

    /** Unit box/sphere/cylinder (axis = local y)/annulus (in the local xz plane), scaled by half and rotated by ax, ay. */
    public record Prim(int shape, Vec center, Vec half, Vec ax, Vec ay, Vec color,
                       int flags, float alpha, float emissive, float param, String id) {}

    public record Light(Vec position, Vec color, float intensity) {}

    /** Floor rectangle of one room and its temperature grid (row major, x first). */
    public record RoomArea(String id, float x0, float z0, float x1, float z1, int cols, int rows, float[] temperatures) {}

    public record Camera(Vec eye, Vec right, Vec up, Vec forward, float scale) {
        public Vec ray(float u, float v, float aspect) {
            return forward.add(right.mul((u * 2 - 1) * aspect * scale)).add(up.mul((1 - v * 2) * scale)).norm();
        }
    }

    public final List<Prim> prims = new ArrayList<>();
    public final List<Light> lights = new ArrayList<>();
    public final List<RoomArea> rooms = new ArrayList<>();
    public Camera camera;
    public float daylight = .6f;
    public boolean heatmap = true;

    public static Vec v(double x, double y, double z) {
        return new Vec((float) x, (float) y, (float) z);
    }

    /** Orbit camera around a floor rectangle; zoom above 1 moves closer. */
    public static Camera orbit(float x0, float z0, float x1, float z1, float yaw, float pitch, float zoom, float aspect) {
        Vec target = v((x0 + x1) / 2, .7, (z0 + z1) / 2);
        double radius = Math.hypot(x1 - x0, z1 - z0) / 2 + .55;
        float scale = .36f;
        double distance = radius / (scale * Math.max(.75, Math.min(aspect, 1.45))) / Math.max(.3f, zoom);
        Vec eye = target.add(v(Math.sin(yaw) * Math.cos(pitch) * distance, Math.sin(pitch) * distance,
                Math.cos(yaw) * Math.cos(pitch) * distance));
        Vec forward = target.sub(eye).norm();
        Vec right = forward.cross(v(0, 1, 0)).norm();
        return new Camera(eye, right, right.cross(forward).norm(), forward, scale);
    }

    /** Device under the normalized screen point (0..1, origin top left), or null. */
    public String pick(float u, float w, float aspect) {
        Vec ray = camera.ray(u, w, aspect);
        String best = null;
        float nearest = Float.MAX_VALUE;
        for (Prim prim : prims) {
            if (prim.id() == null || (prim.flags() & TRANSLUCENT) != 0) continue;
            float t = hit(camera.eye(), ray, prim);
            if (t >= 0 && t < nearest) {
                nearest = t;
                best = prim.id();
            }
        }
        if (best != null) return best;
        // Small devices are hard to hit exactly, so accept the closest one within a hand's width of the ray.
        double closest = .3;
        for (Prim prim : prims) {
            if (prim.id() == null) continue;
            Vec offset = prim.center().sub(camera.eye());
            float along = offset.dot(ray);
            if (along <= 0) continue;
            double distance = Math.sqrt(Math.max(0, offset.dot(offset) - along * along));
            if (distance < closest) {
                closest = distance;
                best = prim.id();
            }
        }
        return best;
    }

    private static float hit(Vec origin, Vec ray, Prim p) {
        Vec az = p.ax().cross(p.ay());
        Vec o = origin.sub(p.center());
        float[] lo = {o.dot(p.ax()) / p.half().x(), o.dot(p.ay()) / p.half().y(), o.dot(az) / p.half().z()};
        float[] ld = {ray.dot(p.ax()) / p.half().x(), ray.dot(p.ay()) / p.half().y(), ray.dot(az) / p.half().z()};
        float near = 0, far = 1e6f;
        // The bounding box is precise enough for clicking.
        for (int i = 0; i < 3; i++) {
            if (Math.abs(ld[i]) < 1e-6f) {
                if (Math.abs(lo[i]) > 1) return -1;
                continue;
            }
            float t0 = (-1 - lo[i]) / ld[i], t1 = (1 - lo[i]) / ld[i];
            near = Math.max(near, Math.min(t0, t1));
            far = Math.min(far, Math.max(t0, t1));
            if (far < near) return -1;
        }
        return near;
    }
}
