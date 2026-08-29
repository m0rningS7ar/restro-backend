const { CONFIG } = require("./index")
const { debug } = require("../utils/debug");

const mySqlPromise = require("mysql2/promise");

const pool =
mySqlPromise.createPool(`${CONFIG.DATABASE_URL}?ssl={"rejectUnauthorized":false}&multipleStatements=true&dateStrings=false&waitForConnections=true&connectionLimit=99&enableKeepAlive=true&keepAliveInitialDelay=10000`);

console.log(`DB Pool Created.`);

exports.getMySqlPromiseConnection = async () => {
  try {
    const conn = await pool.getConnection();
    if (debug.enabled) {
      const origQuery = conn.query.bind(conn);
      conn.query = (...args) => {
        const sql = typeof args[0] === "string" ? args[0] : args[0]?.sql;
        if (sql) debug("SQL:", sql.replace(/\s+/g, " ").slice(0, 200), args[1] ? JSON.stringify(args[1]).slice(0, 150) : "");
        return origQuery(...args);
      };
    }
    return conn;
  } catch (error) {
    console.error("Pool Connection Error: =======>");
    console.error(error);
    throw error;
  }
};
