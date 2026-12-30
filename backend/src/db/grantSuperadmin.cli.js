// Явна видача ролі superadmin: node src/db/grantSuperadmin.cli.js <login>
import "dotenv/config";
import { pool } from "../config/database.js";

const login = process.argv[2];
try {
  if (!login) throw new Error("Вкажіть логін");
  const { rowCount } = await pool.query("UPDATE users SET role = 'superadmin' WHERE login = $1", [login]);
  if (!rowCount) throw new Error(`Користувача "${login}" не знайдено`);
  console.log(`"${login}" тепер superadmin`);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
