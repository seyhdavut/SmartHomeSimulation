package smarthome.ui;

import smarthome.core.Model.*;
import smarthome.render.*;
import smarthome.render.Renderer;
import smarthome.physics.Airflow;
import javax.swing.*;
import java.awt.*;
import java.awt.datatransfer.DataFlavor;
import java.awt.event.*;
import java.awt.image.BufferedImage;
import java.util.concurrent.*;
import java.util.function.*;

public final class Viewport extends JPanel implements AutoCloseable {
    private final ExecutorService worker = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "viewport-render");
        t.setDaemon(true);
        return t;
    });
    private volatile Renderer renderer = new CpuRenderer();
    private volatile BufferedImage image;
    private volatile boolean busy, closed, dirty;
    private volatile String status = "Java CPU preview";
    private Scene.View view;
    private Snapshot snapshot;
    private String room, mode = "Standard";
    private float yaw = .70f, pitch = .48f, zoom = 1;
    private int mx, my;
    private String selected;
    private boolean moving;

    public Viewport(BiConsumer<Kind, Scene.Vec> drop, Consumer<String> select, Consumer<Scene.Vec> move, boolean gpu) {

        setPreferredSize(new Dimension(700, 400));
        setBackground(new Color(34, 43, 54));
        if (gpu)
            worker.execute(() -> {
                try {
                    Renderer r = (Renderer) Class.forName("smarthome.render.VulkanRenderer").getConstructor()
                            .newInstance();
                    renderer = r;
                    status = r.name();
                } catch (Throwable e) {
                    status = "CPU fallback: " + root(e);
                }
            });
        MouseAdapter mouse = new MouseAdapter() {
            public void mousePressed(MouseEvent e) {
                mx = e.getX();
                my = e.getY();
                moving = e.isShiftDown() && selected != null;
                if (SwingUtilities.isLeftMouseButton(e) && !moving && view != null) {
                    selected = Scene.pick(view, mx, my, getWidth(), getHeight());
                    select.accept(selected);
                }
            }

            public void mouseDragged(MouseEvent e) {
                if (moving)
                    return;
                yaw = Math.max(.08f, Math.min(1.48f, yaw + (e.getX() - mx) * .008f));
                pitch = Math.max(.12f, Math.min(1.3f, pitch + (e.getY() - my) * .008f));
                mx = e.getX();
                my = e.getY();
                refresh();
            }

            public void mouseReleased(MouseEvent e) {
                if (moving && view != null)
                    move.accept(Scene.floor(view, e.getX(), e.getY(), getWidth(), getHeight()));
                moving = false;
            }

            public void mouseWheelMoved(MouseWheelEvent e) {
                zoom = Math.max(.55f, Math.min(1.7f, zoom - e.getWheelRotation() * .08f));
                refresh();
            }
        };
        addMouseListener(mouse);
        addMouseMotionListener(mouse);
        addMouseWheelListener(mouse);
        setTransferHandler(new TransferHandler() {
            public boolean canImport(TransferSupport s) {
                return s.isDrop() && s.isDataFlavorSupported(DataFlavor.stringFlavor) && view != null;
            }

            public boolean importData(TransferSupport s) {
                try {
                    Kind k = Kind.valueOf((String) s.getTransferable().getTransferData(DataFlavor.stringFlavor));
                    Point p = s.getDropLocation().getDropPoint();
                    drop.accept(k, Scene.floor(view, p.x, p.y, getWidth(), getHeight()));
                    return true;
                } catch (Exception e) {
                    return false;
                }
            }
        });
    }

    private static String root(Throwable e) {
        while (e.getCause() != null)
            e = e.getCause();
        return e.getClass().getSimpleName() + ": " + e.getMessage();
    }

    public void scene(Snapshot s, String id, String mode) {
        snapshot = s;
        room = id;
        this.mode = mode;
        refresh();
    }

    public String status() {
        return status;
    }

    public void selection(String id) {
        selected = id;
        repaint();
    }

    private void refresh() {
        if (closed || snapshot == null || room == null || getWidth() < 10 || getHeight() < 10)
            return;
        if (busy) {
            dirty = true;
            return;
        }
        Scene.View next = Scene.view(snapshot, room, yaw, pitch, zoom, mode);
        double scale = Math.min(1, Math.min(960.0 / getWidth(), 960.0 / getHeight()));
        int w = Math.max(1, (int) (scale * getWidth())), h = Math.max(1, (int) (scale * getHeight()));
        busy = true;
        worker.execute(() -> {
            try {
                BufferedImage out = renderer.render(next, w, h);
                SwingUtilities.invokeLater(() -> {
                    view = next;
                    image = out;
                    busy = false;
                    repaint();
                    if (dirty) {
                        dirty = false;
                        refresh();
                    }
                });
            } catch (Throwable e) {
                try {
                    renderer.close();
                } catch (Exception ignored) {
                }
                renderer = new CpuRenderer();
                status = "CPU fallback: " + root(e);
                busy = false;
                SwingUtilities.invokeLater(this::refresh);
            }
        });
    }

    private Point project(Scene.Vec p) {
        Scene.Vec q = p.sub(view.camera().eye());
        float z = q.dot(view.camera().forward());
        return new Point(
                (int) (getWidth() / 2f + q.dot(view.camera().right()) / z * getHeight() / (2 * view.camera().scale())),
                (int) (getHeight() / 2f - q.dot(view.camera().up()) / z * getHeight() / (2 * view.camera().scale())));
    }

    @Override
    protected void paintComponent(Graphics gg) {
        super.paintComponent(gg);
        Graphics2D g = (Graphics2D) gg.create();
        if (image != null)
            g.drawImage(image, 0, 0, getWidth(), getHeight(), null);
        if (view != null) {
            Room r = view.room();
            if (mode.equals("Airflow") || mode.equals("Thermal"))
                flow(g);
            for (Device d : view.devices()) {
                if (d.id().equals(selected) || mode.equals("Sensors")
                        && (d.kind().name().contains("SENSOR") || d.kind() == Kind.THERMOSTAT)) {
                    Point p = project(new Scene.Vec((float) d.x(), (float) d.y(), (float) d.z()));
                    g.setColor(Color.YELLOW);
                    g.drawOval(p.x - 8, p.y - 8, 16, 16);
                    g.drawString(d.id(), p.x + 10, p.y);
                }
            }
            g.setColor(new Color(224, 235, 245));
            g.drawString(r.name() + " | " + String.format("%.2f C", r.temperature()) + " | " + mode, 12, 20);
        }
        g.setColor(new Color(210, 225, 235));
        g.drawString("Drag: orbit | wheel: zoom | Shift-drag: move selection | drop devices", 12, getHeight() - 12);
        g.dispose();
    }

    private final java.util.ArrayList<float[]> parts = new java.util.ArrayList<>();
    private final java.util.Random rnd = new java.util.Random(7);
    private long lastNs = System.nanoTime();
    private final Timer anim = new Timer(33, e -> {
        if (mode.equals("Airflow") || mode.equals("Thermal"))
            repaint();
    });
    {
        anim.start();
    }

    private float[] spawn(Room r, java.util.List<Device> ds, boolean init) {
        float[] p = new float[21];
        java.util.List<Device> src = new java.util.ArrayList<>();
        for (Device d : ds)
            if (d.on() && !d.failed() && (d.kind() == Kind.AC || d.kind() == Kind.FAN))
                src.add(d);
        if (!src.isEmpty() && rnd.nextFloat() < .7f && !init) {
            Device d = src.get(rnd.nextInt(src.size()));
            p[0] = (float) Math.max(0, Math.min(r.width(), d.x() + rnd.nextGaussian() * .12));
            p[1] = (float) Math.max(0, d.z() + .05);
            p[2] = (float) Math.max(.3, d.y() - .1);
        } else {
            p[0] = rnd.nextFloat() * (float) r.width();
            p[1] = rnd.nextFloat() * (float) r.depth();
            p[2] = .3f + rnd.nextFloat() * (float) Math.max(.5, r.height() - .5);
        }
        p[3] = 3 + rnd.nextFloat() * 4;
        p[4] = init ? rnd.nextFloat() * p[3] : 0;
        for (int k = 5; k < 21; k += 2) {
            p[k] = p[0];
            p[k + 1] = p[1];
        }
        return p;
    }

    private void flow(Graphics2D g) {
        Room r = view.room();
        java.util.List<Device> ds = view.devices();
        long now = System.nanoTime();
        float dt = Math.min(.05f, (now - lastNs) / 1e9f);
        lastNs = now;
        boolean th = mode.equals("Thermal");
        int n = 20;
        double cw = r.width() / n, cd = r.depth() / n;
        double[][] t = new double[n + 1][n + 1], s = new double[n + 1][n + 1];
        double lo = 1e9, hi = -1e9, mx = .1;
        for (int i = 0; i <= n; i++)
            for (int j = 0; j <= n; j++) {
                var a = Airflow.sample(r, ds, i * cw, j * cd);
                t[i][j] = a.temperature();
                s[i][j] = a.speed();
                lo = Math.min(lo, t[i][j]);
                hi = Math.max(hi, t[i][j]);
                mx = Math.max(mx, s[i][j]);
            }
        double span = Math.max(2, hi - lo), mid = (hi + lo) / 2;
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        int[][] cn = { { 0, 0 }, { 1, 0 }, { 1, 1 }, { 0, 1 } };
        for (int i = 0; i < n; i++)
            for (int j = 0; j < n; j++) {
                double v = th ? ((t[i][j] + t[i + 1][j] + t[i][j + 1] + t[i + 1][j + 1]) / 4 - mid) / span + .5
                        : (s[i][j] + s[i + 1][j] + s[i][j + 1] + s[i + 1][j + 1]) / 4 / mx;
                v = Math.max(0, Math.min(1, v));
                Color c = th ? Color.getHSBColor((float) (1 - v) * .66f, .85f, 1f)
                        : Color.getHSBColor(.55f, (float) (.9 - .5 * v), (float) (.3 + .7 * v));
                g.setColor(new Color(c.getRed(), c.getGreen(), c.getBlue(), th ? 120 : 100 + (int) (80 * v)));
                Polygon p = new Polygon();
                for (int[] k : cn) {
                    Point q = project(new Scene.Vec((float) ((i + k[0]) * cw), .06f, (float) ((j + k[1]) * cd)));
                    p.addPoint(q.x, q.y);
                }
                g.fillPolygon(p);
            }
        while (parts.size() < 240)
            parts.add(spawn(r, ds, true));
        float tm = now / 1e9f;
        g.setStroke(new BasicStroke(2f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
        for (int idx = 0; idx < parts.size(); idx++) {
            float[] p = parts.get(idx);
            var a = Airflow.sample(r, ds, p[0], p[1]);
            System.arraycopy(p, 5, p, 7, 14);
            p[5] = p[0];
            p[6] = p[1];
            double vx = a.vx() * .9 + .10 * Math.sin(p[1] * 2.1 + tm * .7),
                    vz = a.vz() * .9 + .10 * Math.cos(p[0] * 2.3 + tm * .6);
            p[0] += (float) (vx * dt);
            p[1] += (float) (vz * dt);
            p[2] += .05f * (float) Math.sin(tm + p[0] * 3) * dt;
            p[4] += dt;
            if (p[0] < 0 || p[0] > r.width() || p[1] < 0 || p[1] > r.depth() || p[4] > p[3]) {
                parts.set(idx, spawn(r, ds, false));
                continue;
            }
            Color base = th
                    ? Color.getHSBColor(
                            (float) (1 - Math.max(0, Math.min(1, (a.temperature() - mid) / span + .5))) * .66f, .8f, 1f)
                    : new Color(150, 235, 255);
            float fade = Math.min(1, Math.min(p[4], p[3] - p[4]) * 2);
            Point prev = project(new Scene.Vec(p[0], p[2], p[1]));
            for (int k = 0; k < 8; k++) {
                Point q = project(new Scene.Vec(p[5 + 2 * k], p[2], p[6 + 2 * k]));
                g.setColor(
                        new Color(base.getRed(), base.getGreen(), base.getBlue(), (int) (220 * fade * (1 - k / 8f))));
                g.drawLine(prev.x, prev.y, q.x, q.y);
                prev = q;
            }
        }
        g.setStroke(new BasicStroke(1f));
        g.setColor(new Color(210, 225, 235));
        g.drawString((th ? "Thermal" : "Airflow") + ": analytic jet preview (not CFD) | "
                + String.format("%.1f..%.1f C, max %.2f m/s", lo, hi, mx), 12, 38);
    }

    public void close() {
        closed = true;
        anim.stop();
        worker.execute(() -> {
            try {
                renderer.close();
            } catch (Exception ignored) {
            }
        });
        worker.shutdown();
    }
}
