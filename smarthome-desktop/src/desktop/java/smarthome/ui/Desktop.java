package smarthome.ui;

import smarthome.core.*;
import smarthome.core.Model.*;
import smarthome.sdk.*;
import smarthome.persistence.Store;
import smarthome.render.Scene;
import javax.swing.*;
import javax.swing.border.*;
import java.awt.*;
import java.awt.datatransfer.StringSelection;
import java.awt.event.*;
import java.nio.file.*;
import java.util.*;
import java.util.List;
import java.util.concurrent.*;

public final class Desktop extends JFrame {
    private final Simulation sim = Simulation.demo();
    private Snapshot checkpoint = sim.snapshot();
    private final ScheduledExecutorService clock = Executors.newSingleThreadScheduledExecutor();
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Store store = new Store(Path.of("smarthome.db"));
    private final List<PluginLoader> loaders = new ArrayList<>();
    private final List<AutomationAlgorithm> imported = new ArrayList<>();
    private volatile boolean running;
    private volatile int speed = 1;
    private volatile boolean stepping;
    private String room = "room-1", selected;
    private final Viewport viewport;
    private final JTabbedPane rooms = new JTabbedPane();
    private final JComboBox<String> mode = new JComboBox<>(
            new String[] { "Standard", "Airflow", "Thermal", "Sensors" });
    private final JLabel status = new JLabel(), telemetry = new JLabel(), selection = new JLabel("No device selected");
    private final JTextArea console = new JTextArea(), bench = new JTextArea(), sensorText = new JTextArea();
    private final JList<String> devices = new JList<>();
    private final JComboBox<Mode> hvacMode = new JComboBox<>(Mode.values());
    private final JCheckBox power = new JCheckBox("Power / window open"), failed = new JCheckBox("Inject device fault");
    private final JSpinner target = spinner(23, 5, 45, .5), fan = spinner(70, 0, 100, 5), x = spinner(1, 0, 30, .1),
            y = spinner(1, 0, 8, .1), z = spinner(1, 0, 30, .1);
    private final JSpinner outdoor = spinner(32, -60, 65, .5), humidity = spinner(45, 0, 100, 1),
            sun = spinner(70, 0, 100, 5), occupants = spinner(2, 0, 50, 1);
    private final JCheckBox historical = new JCheckBox("Original Erzurum Jan 6 weather");
    private final JComboBox<String> controller = new JComboBox<>(
            new String[] { "Manual", "Hysteresis", "Proportional" });
    private final JSpinner threshold = spinner(25, -60, 65, .5), priority = spinner(10, 0, 1000, 1);
    private final JCheckBox above = new JCheckBox("Above threshold", true), ruleOn = new JCheckBox("Power on", true);
    private final DefaultListModel<String> ruleModel = new DefaultListModel<>();
    private final JList<String> ruleList = new JList<>(ruleModel);
    private final History graph = new History();
    private final javax.swing.Timer timer;
    private List<Device> displayed = List.of();
    private final List<Snapshot> replay = new ArrayList<>();
    private boolean replaying;
    private int replayIndex;
    private long lastRecorded = -1;

    public Desktop(boolean gpu) {
        super("Smart Home Simulation Studio | Java + Vulkan");
        setDefaultCloseOperation(DO_NOTHING_ON_CLOSE);
        setMinimumSize(new Dimension(980, 680));
        setSize(1350, 850);
        setLocationRelativeTo(null);
        viewport = new Viewport(this::add, this::select, this::move, gpu);
        setLayout(new BorderLayout(5, 5));
        add(toolbar(), BorderLayout.NORTH);
        JPanel center = new JPanel(new BorderLayout());
        center.add(viewport, BorderLayout.CENTER);
        center.add(rooms, BorderLayout.SOUTH);
        rooms.setPreferredSize(new Dimension(100, 42));
        rooms.addChangeListener(e -> {
            int i = rooms.getSelectedIndex();
            var s = sim.snapshot();
            if (i >= 0 && i < s.rooms().size()) {
                room = s.rooms().get(i).id();
                select(null);
            }
        });
        JPanel viewportTop = new JPanel(new FlowLayout(FlowLayout.LEFT));
        viewportTop.add(new JLabel("3D Viewport"));
        viewportTop.add(mode);
        center.add(viewportTop, BorderLayout.NORTH);
        JSplitPane middle = new JSplitPane(JSplitPane.HORIZONTAL_SPLIT, library(), center);
        middle.setDividerLocation(180);
        JSplitPane top = new JSplitPane(JSplitPane.HORIZONTAL_SPLIT, middle, inspector());
        top.setResizeWeight(1);
        top.setDividerLocation(1050);
        JSplitPane bottom = new JSplitPane(JSplitPane.HORIZONTAL_SPLIT, inputs(), outputs());
        bottom.setResizeWeight(.5);
        bottom.setDividerLocation(650);
        JSplitPane main = new JSplitPane(JSplitPane.VERTICAL_SPLIT, top, bottom);
        main.setResizeWeight(.65);
        main.setDividerLocation(510);
        add(main, BorderLayout.CENTER);
        add(status, BorderLayout.SOUTH);
        rebuildRooms();
        clock.scheduleAtFixedRate(() -> {
            if (!running || stepping)
                return;
            try {
                for (int i = 0; i < speed && running; i++)
                    sim.step();
            } catch (Throwable e) {
                running = false;
                SwingUtilities.invokeLater(() -> error(e));
            }
        }, 0, 1, TimeUnit.SECONDS);
        timer = new javax.swing.Timer(150, e -> refresh());
        timer.start();
        addWindowListener(new WindowAdapter() {
            public void windowClosing(WindowEvent e) {
                shutdown();
            }
        });
    }

    private static JSpinner spinner(double v, double lo, double hi, double step) {
        return new JSpinner(new SpinnerNumberModel(v, lo, hi, step));
    }

    private static double val(JSpinner s) {
        return ((Number) s.getValue()).doubleValue();
    }

    private static JButton button(String name, Runnable action) {
        JButton b = new JButton(name);
        b.setContentAreaFilled(false);
        b.setOpaque(true);
        b.setBackground(new Color(58, 75, 94));
        b.setForeground(new Color(238, 244, 250));
        b.setBorder(new CompoundBorder(new LineBorder(new Color(87, 105, 125)), new EmptyBorder(5, 9, 5, 9)));
        b.setFocusPainted(false);
        b.addActionListener(e -> {
            try {
                action.run();
            } catch (RuntimeException ex) {
                JOptionPane.showMessageDialog(b, ex.toString(), "Error", JOptionPane.ERROR_MESSAGE);
            }
        });
        return b;
    }

    private static JPanel form() {
        JPanel p = new JPanel();
        p.setLayout(new BoxLayout(p, BoxLayout.Y_AXIS));
        p.setBorder(new EmptyBorder(8, 8, 8, 8));
        return p;
    }

    private static void field(JPanel p, String label, Component c) {
        JPanel row = new JPanel(new BorderLayout(5, 3));
        row.add(new JLabel(label), BorderLayout.WEST);
        row.add(c, BorderLayout.CENTER);
        row.setMaximumSize(new Dimension(Integer.MAX_VALUE, 32));
        p.add(row);
    }

    private static JPanel titled(String title, Component c) {
        JPanel p = new JPanel(new BorderLayout());
        p.setBorder(new TitledBorder(title));
        p.add(c);
        return p;
    }

    private JComponent toolbar() {
        JPanel p = new JPanel(new FlowLayout(FlowLayout.LEFT));
        p.add(button("Run", () -> {
            replaying = false;
            running = true;
        }));
        p.add(button("Pause", () -> running = false));
        p.add(button("Step", () -> {
            running = false;
            replaying = false;
            stepping = true;
            clock.execute(() -> {
                try {
                    sim.step();
                } finally {
                    stepping = false;
                }
            });
        }));
        p.add(button("Reset", () -> {
            running = false;
            replaying = false;
            sim.restore(checkpoint);
            rebuildRooms();
            graph.clear();
            replay.clear();
            lastRecorded = -1;
        }));
        p.add(button("Checkpoint", () -> checkpoint = sim.snapshot()));
        JComboBox<Integer> rate = new JComboBox<>(new Integer[] { 1, 10, 60, 100, 600 });
        rate.addActionListener(e -> speed = (Integer) rate.getSelectedItem());
        p.add(new JLabel("Speed ×"));
        p.add(rate);
        p.add(button("Save DB", () -> {
            Snapshot s = sim.snapshot();
            var ex = sim.extras();
            task(() -> {
                store.save(s);
                new smarthome.persistence.Platform(Path.of("smarthome.db")).saveExtras(ex);
                return "Saved smarthome.db";
            });
        }));
        p.add(button("Load DB", () -> {
            running = false;
            task(() -> {
                Snapshot s = store.load();
                var ex = new smarthome.persistence.Platform(Path.of("smarthome.db")).extras();
                SwingUtilities.invokeLater(() -> {
                    sim.restore(s);
                    sim.replaceExtras(ex);
                    checkpoint = s;
                    rebuildRooms();
                    graph.clear();
                    replay.clear();
                    lastRecorded = -1;
                });
                return "Loaded smarthome.db";
            });
        }));
        p.add(button("New room", () -> {
            newRoom();
        }));
        p.add(button("Platform", () -> new PlatformDialog(this, sim, () -> room, this::rebuildRooms).setVisible(true)));
        p.add(button("Import JAR", this::plugin));
        if (!admin)
            for (var c : p.getComponents())
                if (c instanceof JButton b
                        && java.util.Set.of("Save DB", "Load DB", "Import JAR").contains(b.getText())) {
                    b.setEnabled(false);
                    b.setToolTipText("Admin only");
                }
        return p;
    }

    public static volatile boolean admin = true;

    private JComponent library() {
        JPanel p = new JPanel(new BorderLayout());
        JList<Kind> kinds = new JList<>(Kind.values());
        kinds.setDragEnabled(true);
        kinds.setTransferHandler(new TransferHandler() {
            protected java.awt.datatransfer.Transferable createTransferable(JComponent c) {
                Kind k = kinds.getSelectedValue();
                return k == null ? null : new StringSelection(k.name());
            }

            public int getSourceActions(JComponent c) {
                return COPY;
            }
        });
        p.add(new JScrollPane(kinds));
        p.add(button("Add to room", () -> {
            Kind k = kinds.getSelectedValue();
            if (k != null) {
                Room r = sim.snapshot().room(room);
                add(k, new Scene.Vec((float) r.width() / 2, 0, (float) r.depth() / 2));
            }
        }), BorderLayout.SOUTH);
        return titled("Device Library", p);
    }

    private JComponent inspector() {
        JPanel p = form();
        p.add(selection);
        devices.setSelectionMode(ListSelectionModel.SINGLE_SELECTION);
        devices.addListSelectionListener(e -> {
            if (!e.getValueIsAdjusting() && devices.getSelectedIndex() >= 0
                    && devices.getSelectedIndex() < displayed.size())
                select(displayed.get(devices.getSelectedIndex()).id());
        });
        JScrollPane list = new JScrollPane(devices);
        list.setPreferredSize(new Dimension(210, 100));
        p.add(list);
        field(p, "X (m)", x);
        field(p, "Y (m)", y);
        field(p, "Z (m)", z);
        p.add(power);
        field(p, "Mode", hvacMode);
        field(p, "Target C", target);
        field(p, "Fan %", fan);
        p.add(failed);
        p.add(button("Apply", () -> {
            if (selected == null || replaying)
                return;
            Device d = sim.snapshot().device(selected);
            sim.update(d.position(val(x), val(y), val(z))
                    .control(power.isSelected(), (Mode) hvacMode.getSelectedItem(), val(target), val(fan) / 100)
                    .fault(failed.isSelected()));
        }));
        p.add(button("Delete", () -> {
            if (selected != null && !replaying) {
                sim.remove(selected);
                select(null);
            }
        }));
        return titled("Inspector", new JScrollPane(p));
    }

    private JComponent inputs() {
        JTabbedPane tabs = new JTabbedPane();
        JPanel p = form();
        field(p, "Outdoor C", outdoor);
        field(p, "Humidity %", humidity);
        field(p, "Sunlight %", sun);
        field(p, "Occupants (first room)", occupants);
        p.add(historical);
        p.add(button("Apply environment", () -> sim.environment(new Environment(val(outdoor), val(humidity),
                val(sun) / 100, (int) val(occupants), historical.isSelected()))));
        tabs.addTab("Environment", new JScrollPane(p));
        JPanel a = form();
        field(a, "Controller", controller);
        controller.addActionListener(e -> {
            int i = controller.getSelectedIndex();
            if (i >= 0)
                sim.controller(i == 0 ? null
                        : i == 1 ? Controllers.threshold() : i == 2 ? Controllers.proportional() : imported.get(i - 3));
        });
        field(a, "Room temperature C", threshold);
        field(a, "Priority", priority);
        a.add(above);
        a.add(ruleOn);
        a.add(button("Add rule for selected device", () -> {
            if (selected != null)
                sim.rule(new Rule(UUID.randomUUID().toString(), room, selected, val(threshold), above.isSelected(),
                        ruleOn.isSelected(), (int) val(priority), true));
        }));
        a.add(new JScrollPane(ruleList));
        a.add(button("Delete selected rule", () -> {
            int i = ruleList.getSelectedIndex();
            var rules = sim.snapshot().rules();
            if (i >= 0 && i < rules.size())
                sim.removeRule(rules.get(i).id());
        }));
        tabs.addTab("Automation", new JScrollPane(a));
        JPanel b = form();
        b.add(button("Compare 1h (Hysteresis / Proportional)", () -> {
            Snapshot base = checkpoint;
            task(() -> {
                var r1 = Benchmark.run(base, Controllers.threshold(), 3600);
                var r2 = Benchmark.run(base, Controllers.proportional(), 3600);
                SwingUtilities.invokeLater(() -> bench.setText(r1 + "\n" + r2));
                return "Benchmark completed";
            });
        }));
        b.add(button("Replay recorded frames", () -> {
            running = false;
            if (!replay.isEmpty()) {
                replayIndex = 0;
                replaying = true;
            }
        }));
        b.add(button("Exit replay", () -> replaying = false));
        b.add(button("Export telemetry CSV", () -> {
            List<Snapshot> copy = List.copyOf(replay);
            task(() -> {
                StringBuilder out = new StringBuilder("second,room,temperatureC,humidity,co2ppm,lux,energyWh\n");
                for (Snapshot s : copy)
                    for (Room r : s.rooms())
                        out.append(s.second()).append(',').append(r.id()).append(',').append(r.temperature())
                                .append(',').append(r.humidity()).append(',').append(r.co2()).append(',')
                                .append(r.lux()).append(',').append(r.energyWh()).append('\n');
                Files.writeString(Path.of("telemetry.csv"), out);
                return "Exported telemetry.csv";
            });
        }));
        tabs.addTab("Experiments", b);
        return titled("Simulation Inputs", tabs);
    }

    private JComponent outputs() {
        JTabbedPane t = new JTabbedPane();
        JPanel p = new JPanel(new BorderLayout());
        p.add(telemetry, BorderLayout.NORTH);
        p.add(graph);
        t.addTab("Telemetry", p);
        for (JTextArea a : List.of(console, bench, sensorText)) {
            a.setEditable(false);
            a.setFont(new Font(Font.MONOSPACED, Font.PLAIN, 12));
        }
        t.addTab("Console", new JScrollPane(console));
        t.addTab("Sensors", new JScrollPane(sensorText));
        t.addTab("Benchmark", new JScrollPane(bench));
        return titled("Debug & Outputs", t);
    }

    private void newRoom() {
        JTextField name = new JTextField("New room");
        JSpinner w = spinner(5, 2, 30, .1), d = spinner(4, 2, 30, .1), h = spinner(2.8, 2, 8, .1),
                t = spinner(24, -10, 45, .5);
        JPanel p = form();
        field(p, "Name", name);
        field(p, "Width m", w);
        field(p, "Depth m", d);
        field(p, "Height m", h);
        field(p, "Initial C", t);
        if (JOptionPane.showConfirmDialog(this, p, "Create room", JOptionPane.OK_CANCEL_OPTION) == JOptionPane.OK_OPTION
                && !name.getText().isBlank()) {
            room = sim.addRoom(name.getText(), val(w), val(d), val(h), val(t));
            rebuildRooms();
        }
    }

    private void rebuildRooms() {
        String wanted = room;
        rooms.removeAll();
        var list = sim.snapshot().rooms();
        int chosen = 0;
        for (int i = 0; i < list.size(); i++) {
            Room r = list.get(i);
            rooms.addTab(r.name(), new JPanel());
            if (r.id().equals(wanted))
                chosen = i;
        }
        if (!list.isEmpty()) {
            room = list.get(chosen).id();
            rooms.setSelectedIndex(chosen);
        }
        select(null);
    }

    private void add(Kind k, Scene.Vec pos) {
        if (replaying)
            return;
        select(sim.addDevice(room, k, pos.x(), pos.z()));
    }

    private void move(Scene.Vec p) {
        if (selected == null || replaying)
            return;
        Device d = sim.snapshot().device(selected);
        Room r = sim.snapshot().room(room);
        sim.update(d.position(Math.max(.15, Math.min(r.width() - .15, p.x())), d.y(),
                Math.max(.15, Math.min(r.depth() - .15, p.z()))));
        select(selected);
    }

    private void select(String id) {
        if (id != null) {
            boolean found = false;
            for (Device q : sim.snapshot().devices())
                if (q.id().equals(id))
                    found = true;
            if (!found)
                id = null;
        }
        selected = id;
        viewport.selection(id);
        selection.setText(id == null ? "No device selected" : id);
        if (id == null)
            return;
        Device d = sim.snapshot().device(id);
        x.setValue(d.x());
        y.setValue(d.y());
        z.setValue(d.z());
        power.setSelected(d.on());
        failed.setSelected(d.failed());
        target.setValue(d.target());
        fan.setValue(d.fan() * 100);
        hvacMode.setSelectedItem(d.mode());
    }

    private void refresh() {
        Snapshot live = sim.snapshot(), s = live;
        if (replaying && !replay.isEmpty()) {
            s = replay.get(Math.min(replayIndex++, replay.size() - 1));
            if (replayIndex >= replay.size())
                replayIndex = replay.size() - 1;
        } else if (live.second() != lastRecorded) {
            replay.add(live);
            if (replay.size() > 1200)
                replay.removeFirst();
            lastRecorded = live.second();
        }
        if (s.rooms().stream().noneMatch(r -> r.id().equals(room)))
            return;
        viewport.scene(s, room, (String) mode.getSelectedItem());
        Room r = s.room(room);
        telemetry.setText(String.format("  %.2f C   |   RH %.1f%%   |   CO2 %.0f ppm   |   %.3f kWh   |   %.0f lx",
                r.temperature(), r.humidity(), r.co2(), r.energyWh() / 1000, r.lux()));
        graph.add(s.second(), r.temperature());
        StringBuilder b = new StringBuilder();
        for (smarthome.core.Model.Event e : s.events())
            b.append(e.second()).append(" [").append(e.category()).append("] ").append(e.message()).append('\n');
        if (!console.getText().contentEquals(b)) {
            console.setText(b.toString());
            console.setCaretPosition(console.getDocument().getLength());
        }
        b.setLength(0);
        for (Reading a : s.readings())
            b.append(a.device()).append("  ")
                    .append(a.valid() ? String.format("%.2f %s", a.value(), a.unit()) : "FAULT / INVALID").append('\n');
        sensorText.setText(b.toString());
        List<Device> now = live.devices().stream().filter(d -> d.room().equals(room)).toList();
        if (!now.stream().map(Device::id).toList().equals(displayed.stream().map(Device::id).toList())) {
            displayed = now;
            devices.setListData(now.stream().map(d -> d.id() + " (" + d.kind() + ")").toArray(String[]::new));
        } else
            displayed = now;
        var ruleNames = live.rules().stream().map(a -> a.device() + " " + (a.above() ? ">" : "<") + a.threshold()
                + " -> " + a.power() + " [" + a.priority() + "]").toList();
        if (!Collections.list(ruleModel.elements()).equals(ruleNames)) {
            ruleModel.clear();
            ruleNames.forEach(ruleModel::addElement);
        }
        status.setText("  " + (replaying ? "REPLAY" : running ? "RUNNING" : "PAUSED") + " | t=" + s.second() + " s | "
                + viewport.status() + " | Devices: " + live.devices().size());
    }

    private void plugin() {
        JFileChooser f = new JFileChooser();
        if (f.showOpenDialog(this) != JFileChooser.APPROVE_OPTION)
            return;
        if (JOptionPane.showConfirmDialog(this, "Only load JARs you trust. Plugin code executes with your permissions.",
                "Trusted Java plugin", JOptionPane.OK_CANCEL_OPTION) != JOptionPane.OK_OPTION)
            return;
        try {
            PluginLoader l = new PluginLoader(f.getSelectedFile().toPath());
            loaders.add(l);
            var a = l.algorithms();
            if (a.isEmpty())
                throw new IllegalArgumentException("No ServiceLoader provider");
            imported.add(a.getFirst());
            controller.addItem(a.getFirst().name());
            controller.setSelectedIndex(controller.getItemCount() - 1);
        } catch (Exception | LinkageError e) {
            error(e);
        }
    }

    private void task(Callable<String> a) {
        io.execute(() -> {
            try {
                String m = a.call();
                SwingUtilities.invokeLater(() -> JOptionPane.showMessageDialog(this, m));
            } catch (Exception ex) {
                SwingUtilities.invokeLater(() -> error(ex));
            }
        });
    }

    private void error(Throwable e) {
        JOptionPane.showMessageDialog(this, e.toString(), "Operation failed", JOptionPane.ERROR_MESSAGE);
    }

    private void shutdown() {
        running = false;
        timer.stop();
        clock.shutdownNow();
        io.shutdown();
        viewport.close();
        for (var l : loaders)
            try {
                l.close();
            } catch (Exception ignored) {
            }
        dispose();
    }

    private static final class History extends JPanel {
        private final ArrayDeque<Double> data = new ArrayDeque<>();
        long last = -1;

        void clear() {
            data.clear();
            last = -1;
        }

        void add(long sec, double t) {
            if (sec == last)
                return;
            last = sec;
            data.add(t);
            while (data.size() > 250)
                data.removeFirst();
            repaint();
        }

        protected void paintComponent(Graphics g) {
            super.paintComponent(g);
            int w = getWidth(), h = getHeight();
            g.setColor(new Color(40, 51, 63));
            g.fillRect(0, 0, w, h);
            if (data.size() < 2)
                return;
            double lo = Math.min(20, data.stream().mapToDouble(Double::doubleValue).min().orElse(20)),
                    hi = Math.max(30, data.stream().mapToDouble(Double::doubleValue).max().orElse(30));
            int i = 0, px = 0, py = 0;
            g.setColor(new Color(104, 222, 204));
            for (double t : data) {
                int x = 10 + i * (w - 20) / (data.size() - 1), y = h - 15 - (int) ((t - lo) / (hi - lo) * (h - 30));
                if (i++ > 0)
                    g.drawLine(px, py, x, y);
                px = x;
                py = y;
            }
            g.drawString(String.format("Temperature %.1f - %.1f C", lo, hi), 10, 12);
        }
    }
}
