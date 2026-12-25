package smarthome.core;

import smarthome.core.Model.*;
import smarthome.physics.Thermal;
import smarthome.sdk.*;
import Simulation.Weather.Data.ErzurumJan6Data;

import java.util.*;

public final class Simulation {
  public static final int STEP = 1;
  private final Map<String, Room> rooms = new LinkedHashMap<>();
  private final Map<String, Device> devices = new LinkedHashMap<>();
  private final Map<String, Rule> rules = new LinkedHashMap<>();
  private final ArrayDeque<Event> events = new ArrayDeque<>();
  private final ErzurumJan6Data weather = new ErzurumJan6Data();
  private long second;
  private Environment environment = new Environment(32, 45, .7, 2, false);
  private AutomationAlgorithm algorithm;
  private int serial = 1;

  public Simulation() {
  }

  public static Simulation demo() {
    Simulation s = new Simulation();
    s.addRoom("Living Room", 6, 5, 2.8, 30);
    s.addRoom("Bedroom", 4, 4, 2.8, 28);
    s.addRoom("Kitchen", 4, 3.5, 2.8, 29);
    s.addDevice("room-1", Kind.AC, 3, .22);
    s.addDevice("room-1", Kind.SOFA, 1.5, 3.8);
    s.addDevice("room-1", Kind.TABLE, 3, 2.5);
    s.addDevice("room-1", Kind.TEMPERATURE_SENSOR, 4.8, 1);
    s.addDevice("room-1", Kind.BULB, 3, 2.5);
    return s;
  }

  private void event(String type, String text) {
    if (type.equals("COMMAND"))
      commands++;
    events.addLast(new Event(second, type, text));
    while (events.size() > 500)
      events.removeFirst();
  }

  private String id(String prefix) {
    String id;
    do {
      id = prefix + serial++;
    } while (devices.containsKey(id) || rooms.containsKey(id));
    return id;
  }

  public synchronized String addRoom(String name, double w, double d, double h, double t) {
    String id = "room-" + (rooms.size() + 1);
    while (rooms.containsKey(id))
      id = id("room-");
    rooms.put(id, new Room(id, name, w, d, h, t, 45, 420, 0, 0));
    event("WORLD", "Added " + name);
    return id;
  }

  public synchronized String addDevice(String room, Kind kind, double x, double z) {
    Room r = Objects.requireNonNull(rooms.get(room));
    String id = id(kind.name().toLowerCase(Locale.ROOT) + "-");
    Device d = Model.create(id, r, kind, Math.max(.15, Math.min(r.width() - .15, x)),
        Math.max(.15, Math.min(r.depth() - .15, z)));
    devices.put(id, d);
    event("WORLD", "Added " + id);
    return id;
  }

  public synchronized void update(Device d) {
    Room r = Objects.requireNonNull(rooms.get(d.room()));
    if (!devices.containsKey(d.id()) || !devices.get(d.id()).room().equals(d.room()) || d.x() < 0 || d.x() > r.width()
        || d.y() < 0 || d.y() > r.height() || d.z() < 0 || d.z() > r.depth())
      throw new IllegalArgumentException("Invalid device location");
    devices.put(d.id(), d);
    event("COMMAND", "Updated " + d.id());
  }

  public synchronized void remove(String id) {
    devices.remove(id);
    rules.values().removeIf(r -> r.device().equals(id));
    event("WORLD", "Removed " + id);
  }

  public synchronized void environment(Environment e) {
    environment(e, true);
  }

  public synchronized void environment(Environment e, boolean announce) {
    environment = Objects.requireNonNull(e);
    if (announce)
      event("ENV", "Environment changed");
  }

  public synchronized List<Event> drainEvents() {
    List<Event> pending = List.copyOf(events);
    events.clear();
    return pending;
  }

  public synchronized void note(String category, String message) {
    event(category, message);
  }

  public synchronized void controller(AutomationAlgorithm a) {
    if (a != null)
      a.reset();
    algorithm = a;
    event("ALGORITHM", a == null ? "Manual" : a.name());
  }

  public synchronized void rule(Rule r) {
    if (!rooms.containsKey(r.room()) || !devices.containsKey(r.device()) || !Double.isFinite(r.threshold()))
      throw new IllegalArgumentException("Invalid rule");
    rules.put(r.id(), r);
    event("RULE", "Saved " + r.id());
  }

  public synchronized void removeRule(String id) {
    rules.remove(id);
    event("RULE", "Removed " + id);
  }

  public synchronized boolean command(CommandBuffer.Command command) {
    Device device = devices.get(command.id());
    if (device == null || device.failed() || !device.online())
      return false;
    Device updated = device.control(command.on(), command.mode(), command.target(), command.fan());
    if (!updated.equals(device)) {
      devices.put(device.id(), updated);
      event("COMMAND", device.id() + " on=" + updated.on() + " target=" + updated.target() + " fan=" + updated.fan());
    }
    return true;
  }

  private void apply(CommandBuffer.Command c) {
    try {
      command(c);
    } catch (IllegalArgumentException e) {
      event("ERROR", "Rejected command: " + e.getMessage());
    }
  }

  public synchronized void position(String id, double x, double z) {
    Device device = Objects.requireNonNull(devices.get(id));
    Room room = rooms.get(device.room());
    if (!Model.finite(x, z) || device.kind() != Kind.VACUUM && (x < 0 || x > room.width() || z < 0 || z > room.depth()))
      throw new IllegalArgumentException("Invalid position");
    devices.put(id, device.position(x, device.y(), z));
  }

  public synchronized void step() {
    step(Map.of());
  }

  public synchronized void step(Map<String, Thermal.Boundary> boundaries) {
    step(boundaries, Map.of());
  }

  public synchronized void step(Map<String, Thermal.Boundary> boundaries, Map<String, Double> electricLoads) {
    if (environment.historical()) {
      var w = weather.getWeather((int) (second / 3600 % 24), (int) (second / 60 % 60));
      environment = new Environment(w.temperature, environment.humidity(), w.sunlight, environment.occupants(), true);
    }
    Snapshot before = snapshot();
    if (algorithm != null) {
      try {
        CommandBuffer b = new CommandBuffer();
        algorithm.onStep(before, b);
        b.commands().forEach(this::apply);
      } catch (RuntimeException ex) {
        event("ERROR", "Plugin disabled: " + ex);
        algorithm = null;
      }
    }
    Set<String> claimed = new HashSet<>();
    rules.values().stream().filter(Rule::enabled)
        .sorted(Comparator.comparingInt(Rule::priority).reversed().thenComparing(Rule::id)).forEach(r -> {
          Device d = devices.get(r.device());
          Room room = rooms.get(r.room());
          if (d != null && room != null && matches(r, room) && claimed.add(d.id()))
            apply(new CommandBuffer.Command(d.id(), r.power(), d.mode(), d.target(), d.fan()));
        });
    List<Device> all = List.copyOf(devices.values());
    String first = rooms.keySet().stream().findFirst().orElse("");
    rooms.replaceAll((id, room) -> {
      Thermal.Boundary boundary = boundaries.get(id);
      return boundary == null
          ? Thermal.advance(room, all, environment, STEP, id.equals(first) ? environment.occupants() : 0)
          : Thermal.advance(room, all, environment, STEP, boundary, electricLoads);
    });
    second += STEP;
  }

  public record Cond(String metric, double threshold, boolean above, boolean and) {
  }

  private final Map<String, Cond> extra = new HashMap<>();
  private double noise;
  private long commands;

  public synchronized void extraCond(String ruleId, Cond c) {
    if (c == null)
      extra.remove(ruleId);
    else
      extra.put(ruleId, c);
  }

  public synchronized void replaceExtras(Map<String, Cond> m) {
    extra.clear();
    extra.putAll(m);
  }

  public synchronized Map<String, Cond> extras() {
    return new HashMap<>(extra);
  }

  public synchronized void sensorNoise(double sigma) {
    if (!(sigma >= 0 && sigma <= 5))
      throw new IllegalArgumentException("sigma");
    noise = sigma;
  }

  public synchronized long commandCount() {
    return commands;
  }

  private boolean matches(Rule r, Room room) {
    boolean a = r.above() ? room.temperature() > r.threshold() : room.temperature() < r.threshold();
    Cond c = extra.get(r.id());
    if (c == null)
      return a;
    double v = switch (c.metric()) {
      case "HUMIDITY" -> room.humidity();
      case "CO2" -> room.co2();
      default -> room.lux();
    };
    boolean b = c.above() ? v > c.threshold() : v < c.threshold();
    return c.and() ? a && b : a || b;
  }

  private double noisy(Device d, double v) {
    return noise > 0 ? v + noise * new Random(second * 1000003L + d.id().hashCode()).nextGaussian() : v;
  }

  public synchronized Snapshot snapshot() {
    List<Reading> readings = new ArrayList<>();
    for (Device d : devices.values()) {
      Room r = rooms.get(d.room());
      double v;
      String u;
      switch (d.kind()) {
        case TEMPERATURE_SENSOR, THERMOSTAT -> {
          v = r.temperature();
          u = "C";
        }
        case HUMIDITY_SENSOR -> {
          v = r.humidity();
          u = "%";
        }
        case CO2_SENSOR -> {
          v = r.co2();
          u = "ppm";
        }
        default -> {
          continue;
        }
      }
      readings.add(new Reading(d.id(), r.id(), u, noisy(d, v), !d.failed() && d.online()));
    }
    return new Snapshot(second, environment, new ArrayList<>(rooms.values()), new ArrayList<>(devices.values()),
        new ArrayList<>(rules.values()), readings, new ArrayList<>(events));
  }

  public synchronized void restore(Snapshot snapshot) {
    restore(snapshot, true);
  }

  public synchronized void restore(Snapshot s, boolean announce) {
    rooms.clear();
    devices.clear();
    rules.clear();
    events.clear();
    s.rooms().forEach(r -> rooms.put(r.id(), r));
    s.devices().forEach(d -> devices.put(d.id(), d));
    s.rules().forEach(r -> rules.put(r.id(), r));
    events.addAll(s.events());
    environment = s.environment();
    second = s.second();
    if (algorithm != null)
      algorithm.reset();
    if (announce)
      event("SESSION", "Checkpoint restored");
  }
}
