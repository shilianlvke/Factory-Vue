import java.nio.file.*;
import java.sql.*;
import java.util.*;

/** 通过 SSH 隧道或数据库容器回环连接维护 test，禁止连接其他库。 */
class TestDatabase {
    private static String required(String key) {
        String value = System.getenv(key);
        if (value == null || value.isBlank()) throw new IllegalArgumentException("缺少配置 " + key);
        return value;
    }

    private static Connection connect() throws Exception {
        String host = required("PGHOST");
        int port = Integer.parseInt(required("PGPORT"));
        String database = required("PGDATABASE");
        String user = required("PGUSER");
        if (!host.equals("127.0.0.1") || port < 1 || port > 65535 || !database.equals("test")
                || !Set.of("factory_test_owner", "factory_test_app").contains(user)) {
            throw new IllegalArgumentException("仅允许通过本机隧道使用 test 专用账号");
        }
        String source = required("PGPASSWORD_FILE");
        String password = source.equals("-")
                ? new String(System.in.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8)
                : Files.readString(Path.of(source)).stripTrailing();
        if (password.isEmpty()) throw new IllegalArgumentException("密码文件为空");
        return DriverManager.getConnection("jdbc:postgresql://127.0.0.1:" + port
                + "/test?connectTimeout=5&socketTimeout=20", user, password);
    }

    private static final String STRUCTURE = """
        select 'column', table_name, column_name, data_type, is_nullable, column_default
          from information_schema.columns where table_schema='factory'
        union all
        select 'constraint', c.relname, k.conname, pg_get_constraintdef(k.oid), null, null
          from pg_constraint k join pg_class c on c.oid=k.conrelid
          where c.relnamespace='factory'::regnamespace
        union all
        select 'index', tablename, indexname, indexdef, null, null
          from pg_indexes where schemaname='factory' order by 1,2,3
        """;

    private static String digest(byte[] bytes) throws Exception {
        return HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes));
    }

    private static String structure(Statement sql) throws Exception {
        StringBuilder rows = new StringBuilder();
        try (ResultSet r = sql.executeQuery(STRUCTURE)) {
            while (r.next()) {
                for (int i = 1; i <= 6; i++) rows.append(r.getString(i)).append('\t');
                rows.append('\n');
            }
        }
        return digest(rows.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }

    private static String scalar(Statement sql, String query) throws SQLException {
        try (ResultSet r = sql.executeQuery(query)) {
            r.next();
            return r.getString(1);
        }
    }

    // 清单与结构同事务提交，不覆盖已有的人工模式说明。
    private static void migrate(Connection db, Statement sql, int limit, boolean initialize) throws Exception {
        db.setAutoCommit(false);
        sql.execute("set local lock_timeout='5s'");
        sql.execute("select pg_advisory_xact_lock(170017, 810)");
        String note = scalar(sql, "select obj_description('factory'::regnamespace,'pg_namespace')");
        List<String> history = new ArrayList<>();
        if (note == null) {
            if (!"0".equals(scalar(sql, """
                select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
                where n.nspname not in ('pg_catalog','information_schema') and n.nspname !~ '^pg_'
                  and c.relkind in ('r','p','v','m','f','S')
                """))) throw new SQLException("未登记的非空库，停止初始化");
        } else {
            if (!note.startsWith("factory-migrations\n")) throw new SQLException("模式已有其他说明，停止");
            history.addAll(note.lines().skip(1).toList());
            if (history.isEmpty() || !history.get(history.size()-1).endsWith(" " + structure(sql)))
                throw new SQLException("实际结构与部署清单不符");
        }
        List<Path> files;
        try (var paths = Files.list(Path.of("database/migrations"))) {
            files = paths.filter(p -> p.toString().endsWith(".sql")).sorted().toList();
        }
        if (files.isEmpty() || history.size() > files.size() || limit < history.size())
            throw new SQLException("版本不全或试图降级");
        for (int i=0; i<files.size(); i++) {
            Path path = files.get(i);
            String name = path.getFileName().toString();
            if (!name.matches("%03d_[a-z0-9_]+[.]sql".formatted(i+1)))
                throw new SQLException("版本号必须连续：" + name);
            byte[] bytes = Files.readAllBytes(path);
            String key = name + " " + digest(bytes);
            if (i < history.size()) {
                if (!history.get(i).startsWith(key + " ")) throw new SQLException("已执行版本被修改：" + name);
                System.out.println("已核对 " + key);
            } else if (i < limit) {
                sql.execute(new String(bytes, java.nio.charset.StandardCharsets.UTF_8));
                String entry = key + " factory_test_owner " + java.time.Instant.now() + " OK " + structure(sql);
                history.add(entry);
                String manifest = "factory-migrations\n" + String.join("\n", history);
                sql.execute("comment on schema factory is " + sql.enquoteLiteral(manifest));
                System.out.println("待提交 " + entry);
            }
        }
        if (initialize) {
            sql.execute(Files.readString(Path.of("database/init-dictionary.sql")));
            sql.execute(Files.readString(Path.of("database/grant-test.sql")));
            permissions(sql);
        }
        db.commit();
        System.out.println("已提交版本数 " + history.size());
    }

    private static void permissions(Statement sql) throws SQLException {
        String role = "factory_test_app";
        String ok = scalar(sql, """
            select rolcanlogin and not (rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls)
              and has_database_privilege(oid,'test','CONNECT')
              and not has_database_privilege(oid,'test','CREATE,TEMP')
              and has_schema_privilege(oid,'factory','USAGE')
              and not has_schema_privilege(oid,'factory','CREATE')
              and not has_schema_privilege(oid,'public','CREATE')
            from pg_roles where rolname='factory_test_app'
            """);
        if (!"t".equals(ok)) throw new SQLException("运行账号或模式权限异常");
        Set<String> append = Set.of("market_trade", "admin_log");
        int count = 0;
        try (ResultSet r = sql.executeQuery("""
                select tablename, p, has_table_privilege('factory_test_app',
                       'factory.'||quote_ident(tablename),p),
                       has_table_privilege('factory_test_app','factory.'||quote_ident(tablename),p||' WITH GRANT OPTION')
                from pg_tables cross join unnest(array['SELECT','INSERT','UPDATE','DELETE',
                     'TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p where schemaname='factory'
                """)) {
            while (r.next()) {
                String table = r.getString(1);
                boolean expected = switch (r.getString(2)) {
                    case "SELECT", "INSERT" -> true;
                    case "UPDATE", "DELETE" -> !append.contains(table);
                    default -> false;
                };
                if (r.getBoolean(3) != expected || r.getBoolean(4))
                    throw new SQLException("权限异常 " + table + " " + r.getString(2));
                count++;
            }
        }
        if (count != 80) throw new SQLException("未覆盖十张表");
        System.out.println(role + " 模式、80 项表权限及授权选项通过");
    }

    /** 先核对会话身份和权限，再列出非系统表。 */
    public static void main(String[] args) throws Exception {
        try (Connection db = connect(); Statement sql = db.createStatement()) {
            String mode = args.length == 0 ? "check" : args[0];
            if (args.length > 1 || !Set.of("check","empty","migrate","initial","grant","permissions","initialize","dictionary").contains(mode))
                throw new IllegalArgumentException("未知命令");
            boolean write = Set.of("grant", "migrate", "initial", "initialize", "dictionary").contains(mode);
            if (write && !required("PGUSER").equals("factory_test_owner"))
                throw new SQLException("迁移仅允许建表账号");
            db.setReadOnly(!write);
            try (ResultSet r = sql.executeQuery("""
                    select current_database(), current_user, current_schema(), current_setting('server_version'),
                           has_schema_privilege(current_user,'factory','CREATE')
                    """)) {
                r.next();
                String user = required("PGUSER");
                if (!"test".equals(r.getString(1)) || !user.equals(r.getString(2))
                        || !"factory".equals(r.getString(3)) || !r.getString(4).startsWith("17.")
                        || r.getBoolean(5) != user.equals("factory_test_owner")) {
                    throw new SQLException("库名、角色、模式、版本或建表权限不符");
                }
                System.out.println("test " + user + " factory PostgreSQL " + r.getString(4)
                        + " CREATE=" + r.getBoolean(5));
            }
            if (mode.equals("dictionary")) {
                db.setAutoCommit(false);
                sql.execute(Files.readString(Path.of("database/init-dictionary.sql")));
                db.commit();
                System.out.println("已核对并写入中文说明");
                return;
            }
            if (mode.equals("grant")) {
                db.setAutoCommit(false);
                sql.execute(Files.readString(Path.of("database/grant-test.sql")));
                permissions(sql);
                db.commit();
                return;
            }
            if (mode.equals("permissions")) {
                permissions(sql);
                return;
            }
            if (write) {
                migrate(db, sql, mode.equals("initial") ? 1 : Integer.MAX_VALUE, mode.equals("initialize"));
                return;
            }
            int count = 0;
            try (ResultSet r = sql.executeQuery("""
                    select schemaname, tablename from pg_tables
                    where schemaname not in ('pg_catalog','information_schema') order by 1,2
                    """)) {
                while (r.next()) {
                    System.out.println(r.getString(1) + "." + r.getString(2));
                    count++;
                }
            }
            System.out.println("非系统表数量 " + count);
            if (args.length == 1 && args[0].equals("empty") && count != 0)
                throw new SQLException("已有表，停止初始化");
        }
    }
}
