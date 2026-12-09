package smarthome.render;

import java.awt.*;
import java.awt.image.BufferedImage;
import java.util.*;
import smarthome.render.Scene.*;

/** Java2D perspective mesh preview, no GPU dependency. */
public final class CpuRenderer implements Renderer {
    public String name() {
        return "Java CPU preview";
    }

    record Face(int[] x, int[] y, float depth, Color color) {
    }

    public BufferedImage render(View s, int w, int h) {
        BufferedImage im = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = im.createGraphics();
        g.setColor(new Color(34, 43, 54));
        g.fillRect(0, 0, w, h);
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        ArrayList<Face> faces = new ArrayList<>();
        int[][] inds = { { 0, 1, 3, 2 }, { 4, 6, 7, 5 }, { 0, 4, 5, 1 }, { 2, 3, 7, 6 }, { 0, 2, 6, 4 },
                { 1, 5, 7, 3 } };
        float[] shades = { .75f, .95f, .66f, 1, .82f, .9f };
        for (Box b : s.boxes()) {
            Vec[] p = new Vec[8];
            for (int i = 0; i < 8; i++)
                p[i] = new Vec((i & 1) == 0 ? b.min().x() : b.max().x(), (i & 2) == 0 ? b.min().y() : b.max().y(),
                        (i & 4) == 0 ? b.min().z() : b.max().z());
            for (int fi = 0; fi < 6; fi++) {
                int[] xs = new int[4], ys = new int[4];
                float dep = 0;
                boolean valid = true;
                for (int j = 0; j < 4; j++) {
                    Vec q = p[inds[fi][j]].sub(s.camera().eye());
                    float z = q.dot(s.camera().forward());
                    if (z <= .01) {
                        valid = false;
                        break;
                    }
                    dep += z;
                    xs[j] = (int) (w * .5 + q.dot(s.camera().right()) / z * h / (2 * s.camera().scale()));
                    ys[j] = (int) (h * .5 - q.dot(s.camera().up()) / z * h / (2 * s.camera().scale()));
                }
                if (valid) {
                    Vec c = b.color().mul(shades[fi]);
                    faces.add(new Face(xs, ys, dep / 4, new Color(clamp(c.x()), clamp(c.y()), clamp(c.z()))));
                }
            }
        }
        faces.sort(Comparator.comparingDouble(Face::depth).reversed());
        for (Face f : faces) {
            g.setColor(f.color());
            g.fillPolygon(f.x(), f.y(), 4);
            g.setColor(new Color(25, 31, 40, 85));
            g.drawPolygon(f.x(), f.y(), 4);
        }
        g.dispose();
        return im;
    }

    private float clamp(float x) {
        return Math.max(0, Math.min(1, x));
    }
}
