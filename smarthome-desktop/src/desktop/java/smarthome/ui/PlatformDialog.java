package smarthome.ui;

import smarthome.core.*;
import smarthome.core.Model.*;
import smarthome.persistence.*;
import javax.swing.*;
import javax.swing.table.DefaultTableModel;
import java.awt.*;
import java.nio.file.*;
import java.util.*;
import java.util.function.Supplier;

/**
 * Login, scenes, rule templates + AND/OR rules, sensor noise, named scenarios
 * and comparison.
 */
public final class PlatformDialog extends JDialog {
  private final Simulation sim;
  private final Supplier<String> room;
  private final Platform db = new Platform(Path.of("smarthome.db"));
  private final DefaultTableModel table = new DefaultTableModel(
      new String[] { "Scenario", "Seconds", "kWh", "Device on-seconds", "Commands", "RMSE vs 23C", "Run at" }, 0);
  private final JComboBox<String> scenes = new JComboBox<>(), devs = new JComboBox<>(),
      scenarioNames = new JComboBox<>();
  private final Map<String, Map<String, Simulation.Cond>> extras = new HashMap<>();

  /**
   * Returns the signed-in role ("admin"/"user") or null. Accounts are seeded;
   * there is no self-registration.
   */
  public static String login(Platform p) {
    try {
      p.seedDefaults();
      JTextField u = new JTextField(14);
      JPasswordField w = new JPasswordField(14);
      JPanel g = new JPanel(new GridLayout(0, 2, 4, 4));
      g.add(new JLabel("User"));
      g.add(u);
      g.add(new JLabel("Password"));
      g.add(w);
      for (int i = 0; i < 5; i++) {
        if (JOptionPane.showConfirmDialog(null, g, "Sign in", JOptionPane.OK_CANCEL_OPTION,
            JOptionPane.PLAIN_MESSAGE) != JOptionPane.OK_OPTION)
          return null;
        String role = p.login(u.getText().trim(), w.getPassword());
        if (role != null)
          return role;
        JOptionPane.showMessageDialog(null, "Invalid credentials");
      }
    } catch (Exception e) {
      JOptionPane.showMessageDialog(null, "Login unavailable: " + e);
    }
    return null;
  }

  private static JSpinner sp(double v, double lo, double hi, double st) {
    return new JSpinner(new SpinnerNumberModel(v, lo, hi, st));
  }

  private static double num(JSpinner s) {
    return ((Number) s.getValue()).doubleValue();
  }

  private void err(Throwable e) {
    JOptionPane.showMessageDialog(this, e.getMessage() == null ? e.toString() : e.getMessage(), "Platform",
        JOptionPane.ERROR_MESSAGE);
  }

  private interface Act {
    void run() throws Exception;
  }

  private JButton btn(String n, Act a) {
    JButton b = new JButton(n);
    b.addActionListener(e -> {
      try {
        a.run();
      } catch (Exception x) {
        err(x);
      }
    });
    return b;
  }

  public PlatformDialog(Frame owner, Simulation sim, Supplier<String> room, Runnable refresh) {
    super(owner, "Platform: scenes, rules, scenarios", false);
    this.sim = sim;
    this.room = room;
    JTabbedPane t = new JTabbedPane();
    JTextField sn = new JTextField(10);
    JPanel a = new JPanel(new FlowLayout(FlowLayout.LEFT));
    a.add(new JLabel("Scene name"));
    a.add(sn);
    a.add(btn("Save current room", () -> {
      String n = sn.getText().trim();
      if (n.isEmpty())
        throw new IllegalArgumentException("Scene name required");
      db.saveScene(n, sim.snapshot().devices().stream().filter(d -> d.room().equals(room.get()))
          .map(d -> new Platform.SceneDev(d.id(), d.on(), d.mode().name(), d.target(), d.fan())).toList());
      reload();
    }));
    a.add(scenes);
    a.add(btn("Apply scene", () -> {
      Snapshot s = sim.snapshot();
      for (Platform.SceneDev d : db.scene((String) scenes.getSelectedItem())) {
        if (s.devices().stream().anyMatch(x -> x.id().equals(d.id())))
          sim.update(s.device(d.id()).control(d.on(), Mode.valueOf(d.mode()), d.target(), d.fan()));
      }
      refresh.run();
    }));
    t.addTab("Scenes", a);
    String[] tpl = { "Cool: AC on above 26C", "Cool: AC off below 24C", "Heat: AC on below 18C",
        "Fan: FAN on above 24C" };
    JComboBox<String> tc = new JComboBox<>(tpl);
    JPanel r = new JPanel(new GridLayout(0, 4, 4, 4));
    r.add(new JLabel("Template"));
    r.add(tc);
    r.add(btn("Apply template", () -> {
      int i = tc.getSelectedIndex();
      Kind k = i == 3 ? Kind.FAN : Kind.AC;
      Snapshot s = sim.snapshot();
      Device d = s.devices().stream().filter(x -> x.room().equals(room.get()) && x.kind() == k).findFirst()
          .orElseThrow(() -> new IllegalStateException("No " + k + " in this room"));
      if (k == Kind.AC)
        sim.update(d.control(d.on(), i == 2 ? Mode.HEAT : Mode.COOL, d.target(), d.fan()));
      double[] th = { 26, 24, 18, 24 };
      boolean[] ab = { true, false, false, true }, pw = { true, false, true, true };
      sim.rule(new Rule("tpl-" + i + "-" + d.id(), room.get(), d.id(), th[i], ab[i], pw[i], 5, true));
      refresh.run();
    }));
    r.add(new JLabel());
    JTextField rid = new JTextField("custom-1");
    JSpinner t1 = sp(26, -20, 60, .5), t2 = sp(60, 0, 5000, 1), pr = sp(5, 0, 100, 1);
    JCheckBox ab1 = new JCheckBox("temp above", true), ab2 = new JCheckBox("2nd above", true),
        pw = new JCheckBox("turn ON", true);
    JComboBox<String> m2 = new JComboBox<>(new String[] { "(none)", "HUMIDITY", "CO2", "LUX" }),
        op = new JComboBox<>(new String[] { "AND", "OR" });
    for (java.awt.Component c : new java.awt.Component[] { new JLabel("Rule id"), rid, new JLabel("Device"), devs,
        new JLabel("Temp threshold"), t1, ab1, pw, new JLabel("2nd metric"), m2, new JLabel("2nd threshold"), t2, ab2,
        op, new JLabel("Priority"), pr })
      r.add(c);
    r.add(btn("Save rule", () -> {
      String id = rid.getText().trim();
      String dv = (String) devs.getSelectedItem();
      if (id.isEmpty() || dv == null)
        throw new IllegalArgumentException("Rule id and device required");
      sim.rule(new Rule(id, room.get(), dv, num(t1), ab1.isSelected(), pw.isSelected(), (int) num(pr), true));
      if (m2.getSelectedIndex() > 0)
        sim.extraCond(id,
            new Simulation.Cond((String) m2.getSelectedItem(), num(t2), ab2.isSelected(), op.getSelectedIndex() == 0));
      else
        sim.extraCond(id, null);
      refresh.run();
    }));
    JSpinner nz = sp(0, 0, 2, .05);
    r.add(new JLabel("Sensor noise sigma"));
    r.add(nz);
    r.add(btn("Set noise", () -> sim.sensorNoise(num(nz))));
    t.addTab("Rules & sensors", r);
    JTextField nm = new JTextField(10);
    JSpinner du = sp(3600, 60, 86400, 60);
    JPanel s = new JPanel(new BorderLayout());
    JPanel top = new JPanel(new FlowLayout(FlowLayout.LEFT));
    top.add(new JLabel("Scenario"));
    top.add(nm);
    top.add(new JLabel("seconds"));
    top.add(du);
    top.add(btn("Save & run", () -> run(nm.getText(), (int) num(du), null)));
    top.add(scenarioNames);
    top.add(btn("Replay saved", () -> run((String) scenarioNames.getSelectedItem(), (int) num(du),
        Path.of("scenarios", scenarioNames.getSelectedItem() + ".db"))));
    s.add(top, BorderLayout.NORTH);
    JTable jt = new JTable(table);
    jt.setAutoCreateRowSorter(true);
    s.add(new JScrollPane(jt), BorderLayout.CENTER);
    t.addTab("Scenarios & compare", s);
    add(t);
    setSize(900, 360);
    setLocationRelativeTo(owner);
    reload();
  }

  private void reload() {
    try {
      scenes.removeAllItems();
      for (String n : db.sceneNames())
        scenes.addItem(n);
      devs.removeAllItems();
      for (Device d : sim.snapshot().devices())
        if (d.room().equals(room.get()))
          devs.addItem(d.id());
      scenarioNames.removeAllItems();
      Set<String> seen = new LinkedHashSet<>();
      table.setRowCount(0);
      for (Platform.Result x : db.results()) {
        seen.add(x.name());
        table.addRow(new Object[] { x.name(), x.seconds(), String.format("%.4f", x.kWh()), x.onSeconds(), x.commands(),
            String.format("%.3f", x.rmse()), x.at() });
      }
      seen.forEach(scenarioNames::addItem);
    } catch (Exception e) {
      err(e);
    }
  }

  private void run(String raw, int secs, Path from) throws Exception {
    String name = raw == null ? "" : raw.replaceAll("[^A-Za-z0-9_-]", "_");
    if (name.isBlank())
      throw new IllegalArgumentException("Scenario name required");
    Path f = Path.of("scenarios", name + ".db");
    Snapshot snap;
    Map<String, Simulation.Cond> ex;
    if (from == null) {
      snap = sim.snapshot();
      ex = sim.extras();
      Files.createDirectories(f.getParent());
      new Store(f).save(snap);
      extras.put(name, ex);
    } else {
      snap = new Store(from).load();
      ex = extras.getOrDefault(name, sim.extras());
    }
    new Thread(() -> {
      try {
        Simulation s = new Simulation();
        s.restore(snap);
        ex.forEach(s::extraCond);
        long c0 = s.commandCount();
        String rid = snap.rooms().getFirst().id();
        double sq = 0, on = 0;
        for (int i = 0; i < secs; i++) {
          s.step();
          Snapshot p = s.snapshot();
          double e = p.room(rid).temperature() - 23;
          sq += e * e;
          for (Device d : p.devices())
            if (d.on() && !d.failed())
              on++;
        }
        Snapshot end = s.snapshot();
        db.addResult(new Platform.Result(name, secs, (end.energyWh() - snap.energyWh()) / 1000, on,
            (int) (s.commandCount() - c0), Math.sqrt(sq / secs), java.time.LocalDateTime.now().withNano(0).toString()));
        SwingUtilities.invokeLater(this::reload);
      } catch (Exception e) {
        SwingUtilities.invokeLater(() -> err(e));
      }
    }, "scenario-run").start();
  }
}
