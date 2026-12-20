package smarthome.persistence;

import smarthome.core.Model.*;
import java.sql.*;
import java.nio.file.Path;
import java.util.*;

public final class Store {
    private final String url;

    public Store(Path file) {
        url = "jdbc:sqlite:" + file.toAbsolutePath();
    }

    private Connection connect() throws SQLException {
        Connection c = DriverManager.getConnection(url);
        try (Statement s = c.createStatement()) {
            s.execute("PRAGMA foreign_keys=ON");
            s.execute("PRAGMA busy_timeout=5000");
            s.execute(
                    "CREATE TABLE IF NOT EXISTS meta (id INTEGER PRIMARY KEY CHECK(id=1), seconds INTEGER,outdoor REAL, humidity REAL,sunlight REAL, occupants INTEGER,historical INTEGER)");
            s.execute(
                    "CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY,name TEXT,w REAL,d REAL,h REAL,t REAL,rh REAL,co2 REAL,lux REAL,wh REAL)");
            s.execute(
                    "CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY,room TEXT REFERENCES rooms(id),kind TEXT,x REAL,y REAL,z REAL,onflag INTEGER,mode TEXT,target REAL,fan REAL,watts REAL,capacity REAL,failed INTEGER)");
            s.execute(
                    "CREATE TABLE IF NOT EXISTS rules(id TEXT PRIMARY KEY,room TEXT REFERENCES rooms(id),device TEXT REFERENCES devices(id),threshold REAL,above INTEGER,power INTEGER,priority INTEGER,enabled INTEGER)");
            s.execute(
                    "CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY,seconds INTEGER,category TEXT,message TEXT)");
        } catch (SQLException e) {
            c.close();
            throw e;
        }
        return c;
    }

    private static void row(Connection c, String sql, Object... vals) throws SQLException {
        try (PreparedStatement p = c.prepareStatement(sql)) {
            for (int i = 0; i < vals.length; i++)
                p.setObject(i + 1, vals[i]);
            p.executeUpdate();
        }
    }

    public void save(Snapshot x) throws SQLException {
        try (Connection c = connect()) {
            c.setAutoCommit(false);
            try {
                try (Statement s = c.createStatement()) {
                    for (String t : List.of("rules", "devices", "rooms", "events", "meta"))
                        s.executeUpdate("DELETE FROM " + t);
                }
                Environment e = x.environment();
                row(c, "INSERT INTO meta VALUES(1,?,?,?,?,?,?)", x.second(), e.outdoor(), e.humidity(), e.sunlight(),
                        e.occupants(), e.historical() ? 1 : 0);
                for (Room r : x.rooms())
                    row(c, "INSERT INTO rooms VALUES(?,?,?,?,?,?,?,?,?,?)", r.id(), r.name(), r.width(), r.depth(),
                            r.height(), r.temperature(), r.humidity(), r.co2(), r.lux(), r.energyWh());
                for (Device d : x.devices())
                    row(c, "INSERT INTO devices VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)", d.id(), d.room(), d.kind().name(),
                            d.x(), d.y(), d.z(), d.on() ? 1 : 0, d.mode().name(), d.target(), d.fan(), d.watts(),
                            d.capacity(), d.failed() ? 1 : 0);
                for (Rule r : x.rules())
                    row(c, "INSERT INTO rules VALUES(?,?,?,?,?,?,?,?)", r.id(), r.room(), r.device(), r.threshold(),
                            r.above() ? 1 : 0, r.power() ? 1 : 0, r.priority(), r.enabled() ? 1 : 0);
                int i = 0;
                for (Event a : x.events())
                    row(c, "INSERT INTO events VALUES(?,?,?,?)", ++i, a.second(), a.category(), a.message());
                c.commit();
            } catch (SQLException | RuntimeException ex) {
                c.rollback();
                throw ex;
            }
        }
    }

    public Snapshot load() throws SQLException {
        try (Connection c = connect(); Statement s = c.createStatement()) {
            long sec;
            Environment e;
            try (ResultSet r = s.executeQuery("SELECT * FROM meta WHERE id=1")) {
                if (!r.next())
                    throw new SQLException("No saved project");
                sec = r.getLong(2);
                e = new Environment(r.getDouble(3), r.getDouble(4), r.getDouble(5), r.getInt(6), r.getBoolean(7));
            }
            List<Room> rooms = new ArrayList<>();
            List<Device> devices = new ArrayList<>();
            List<Rule> rules = new ArrayList<>();
            List<Event> events = new ArrayList<>();
            try (ResultSet r = s.executeQuery("SELECT * FROM rooms ORDER BY rowid")) {
                while (r.next())
                    rooms.add(new Room(r.getString(1), r.getString(2), r.getDouble(3), r.getDouble(4), r.getDouble(5),
                            r.getDouble(6), r.getDouble(7), r.getDouble(8), r.getDouble(9), r.getDouble(10)));
            }
            try (ResultSet r = s.executeQuery("SELECT * FROM devices ORDER BY rowid")) {
                while (r.next())
                    devices.add(new Device(r.getString(1), r.getString(2), Kind.valueOf(r.getString(3)), r.getDouble(4),
                            r.getDouble(5), r.getDouble(6), r.getBoolean(7), Mode.valueOf(r.getString(8)),
                            r.getDouble(9), r.getDouble(10), r.getDouble(11), r.getDouble(12), r.getBoolean(13)));
            }
            try (ResultSet r = s.executeQuery("SELECT * FROM rules ORDER BY rowid")) {
                while (r.next())
                    rules.add(new Rule(r.getString(1), r.getString(2), r.getString(3), r.getDouble(4), r.getBoolean(5),
                            r.getBoolean(6), r.getInt(7), r.getBoolean(8)));
            }
            try (ResultSet r = s.executeQuery("SELECT * FROM events ORDER BY seq")) {
                while (r.next())
                    events.add(new Event(r.getLong(2), r.getString(3), r.getString(4)));
            }
            return new Snapshot(sec, e, rooms, devices, rules, List.of(), events);
        }
    }
}
