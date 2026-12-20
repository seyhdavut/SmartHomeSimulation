package smarthome.persistence;

import java.nio.file.Path;
import java.security.*;
import java.sql.*;
import java.util.*;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

/**
 * Users (PBKDF2 hashed), scenes and scenario results in the same SQLite file.
 */
public final class Platform {
    public record SceneDev(String id, boolean on, String mode, double target, double fan) {
    }

    public record Result(String name, int seconds, double kWh, double onSeconds, int commands, double rmse, String at) {
    }

    private final String url;

    public Platform(Path f) {
        url = "jdbc:sqlite:" + f.toAbsolutePath();
    }

    private Connection c() throws SQLException {
        Connection c = DriverManager.getConnection(url);
        try (Statement s = c.createStatement()) {
            s.execute("PRAGMA busy_timeout=5000");
            s.execute(
                    "CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY,salt BLOB,hash BLOB,role TEXT NOT NULL DEFAULT 'user')");
            try {
                s.execute("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'");
            } catch (SQLException ignored) {
            }
            s.execute(
                    "CREATE TABLE IF NOT EXISTS rule_ext(rule TEXT PRIMARY KEY,metric TEXT,threshold REAL,above INTEGER,and_op INTEGER)");
            s.execute(
                    "CREATE TABLE IF NOT EXISTS scenes(name TEXT,dev TEXT,onflag INTEGER,mode TEXT,target REAL,fan REAL,PRIMARY KEY(name,dev))");
            s.execute(
                    "CREATE TABLE IF NOT EXISTS scenario_results(name TEXT,seconds INTEGER,kwh REAL,on_seconds REAL,commands INTEGER,rmse REAL,at TEXT)");
        } catch (SQLException e) {
            c.close();
            throw e;
        }
        return c;
    }

    private static byte[] hash(char[] pw, byte[] salt) throws GeneralSecurityException {
        return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
                .generateSecret(new PBEKeySpec(pw, salt, 120000, 256)).getEncoded();
    }

    public boolean hasUsers() throws SQLException {
        try (Connection c = c();
                Statement s = c.createStatement();
                ResultSet r = s.executeQuery("SELECT COUNT(*) FROM users")) {
            return r.getInt(1) > 0;
        }
    }

    public void register(String name, char[] pw) throws Exception {
        register(name, pw, "user");
    }

    public void register(String name, char[] pw, String role) throws Exception {
        if (name.isBlank() || pw.length < 6)
            throw new IllegalArgumentException("User name required, password min 6 characters");
        byte[] salt = new byte[16];
        new SecureRandom().nextBytes(salt);
        try (Connection c = c();
                PreparedStatement p = c.prepareStatement("INSERT INTO users(name,salt,hash,role) VALUES(?,?,?,?)")) {
            p.setString(1, name);
            p.setBytes(2, salt);
            p.setBytes(3, hash(pw, salt));
            p.setString(4, role);
            p.executeUpdate();
        }
    }

    private boolean exists(String name) throws SQLException {
        try (Connection c = c(); PreparedStatement p = c.prepareStatement("SELECT 1 FROM users WHERE name=?")) {
            p.setString(1, name);
            try (ResultSet r = p.executeQuery()) {
                return r.next();
            }
        }
    }

    /**
     * Creates the built-in accounts if missing (no self-registration). Change the
     * default passwords for real use.
     */
    public void seedDefaults() throws Exception {
        if (!exists("admin"))
            register("admin", "admin123".toCharArray(), "admin");
        if (!exists("user"))
            register("user", "user123".toCharArray(), "user");
    }

    /** Returns the role on success, otherwise null. */
    public String login(String name, char[] pw) throws Exception {
        try (Connection c = c();
                PreparedStatement p = c.prepareStatement("SELECT salt,hash,role FROM users WHERE name=?")) {
            p.setString(1, name);
            try (ResultSet r = p.executeQuery()) {
                return r.next() && MessageDigest.isEqual(r.getBytes(2), hash(pw, r.getBytes(1))) ? r.getString(3)
                        : null;
            }
        }
    }

    public boolean verify(String name, char[] pw) throws Exception {
        return login(name, pw) != null;
    }

    public void saveExtras(Map<String, smarthome.core.Simulation.Cond> m) throws SQLException {
        try (Connection c = c()) {
            c.setAutoCommit(false);
            try (Statement s = c.createStatement();
                    PreparedStatement p = c.prepareStatement("INSERT INTO rule_ext VALUES(?,?,?,?,?)")) {
                s.executeUpdate("DELETE FROM rule_ext");
                for (var e : m.entrySet()) {
                    var v = e.getValue();
                    p.setString(1, e.getKey());
                    p.setString(2, v.metric());
                    p.setDouble(3, v.threshold());
                    p.setInt(4, v.above() ? 1 : 0);
                    p.setInt(5, v.and() ? 1 : 0);
                    p.executeUpdate();
                }
                c.commit();
            } catch (SQLException e) {
                c.rollback();
                throw e;
            }
        }
    }

    public Map<String, smarthome.core.Simulation.Cond> extras() throws SQLException {
        Map<String, smarthome.core.Simulation.Cond> m = new HashMap<>();
        try (Connection c = c();
                Statement s = c.createStatement();
                ResultSet r = s.executeQuery("SELECT * FROM rule_ext")) {
            while (r.next())
                m.put(r.getString(1), new smarthome.core.Simulation.Cond(r.getString(2), r.getDouble(3),
                        r.getBoolean(4), r.getBoolean(5)));
        }
        return m;
    }

    public void saveScene(String name, List<SceneDev> l) throws SQLException {
        try (Connection c = c()) {
            c.setAutoCommit(false);
            try (PreparedStatement d = c.prepareStatement("DELETE FROM scenes WHERE name=?");
                    PreparedStatement p = c.prepareStatement("INSERT INTO scenes VALUES(?,?,?,?,?,?)")) {
                d.setString(1, name);
                d.executeUpdate();
                for (SceneDev s : l) {
                    p.setString(1, name);
                    p.setString(2, s.id());
                    p.setInt(3, s.on() ? 1 : 0);
                    p.setString(4, s.mode());
                    p.setDouble(5, s.target());
                    p.setDouble(6, s.fan());
                    p.executeUpdate();
                }
                c.commit();
            } catch (SQLException e) {
                c.rollback();
                throw e;
            }
        }
    }

    public List<SceneDev> scene(String name) throws SQLException {
        List<SceneDev> l = new ArrayList<>();
        try (Connection c = c();
                PreparedStatement p = c
                        .prepareStatement("SELECT dev,onflag,mode,target,fan FROM scenes WHERE name=?")) {
            p.setString(1, name);
            try (ResultSet r = p.executeQuery()) {
                while (r.next())
                    l.add(new SceneDev(r.getString(1), r.getBoolean(2), r.getString(3), r.getDouble(4),
                            r.getDouble(5)));
            }
        }
        return l;
    }

    public List<String> sceneNames() throws SQLException {
        List<String> l = new ArrayList<>();
        try (Connection c = c();
                Statement s = c.createStatement();
                ResultSet r = s.executeQuery("SELECT DISTINCT name FROM scenes ORDER BY name")) {
            while (r.next())
                l.add(r.getString(1));
        }
        return l;
    }

    public void addResult(Result x) throws SQLException {
        try (Connection c = c();
                PreparedStatement p = c.prepareStatement("INSERT INTO scenario_results VALUES(?,?,?,?,?,?,?)")) {
            p.setString(1, x.name());
            p.setInt(2, x.seconds());
            p.setDouble(3, x.kWh());
            p.setDouble(4, x.onSeconds());
            p.setInt(5, x.commands());
            p.setDouble(6, x.rmse());
            p.setString(7, x.at());
            p.executeUpdate();
        }
    }

    public List<Result> results() throws SQLException {
        List<Result> l = new ArrayList<>();
        try (Connection c = c();
                Statement s = c.createStatement();
                ResultSet r = s.executeQuery("SELECT * FROM scenario_results ORDER BY rowid")) {
            while (r.next())
                l.add(new Result(r.getString(1), r.getInt(2), r.getDouble(3), r.getDouble(4), r.getInt(5),
                        r.getDouble(6), r.getString(7)));
        }
        return l;
    }
}
