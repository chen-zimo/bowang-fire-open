import { DatabaseSync } from "node:sqlite";

// The SQL and transaction semantics are real SQLite; only the D1 wrapper is local.
export function sqliteD1() {
  const database = new DatabaseSync(":memory:");
  return {
    database,
    prepare(sql) {
      const statement = {
        args: [],
        bind(...args) { this.args = args; return this; },
        execute() { const r = database.prepare(sql).run(...this.args); return { meta: { changes: Number(r.changes) } }; },
        async run() { return this.execute(); },
        async first() { return database.prepare(sql).get(...this.args) || null; },
        async all() { return { results: database.prepare(sql).all(...this.args) }; },
      };
      return statement;
    },
    async batch(statements) {
      database.exec("BEGIN");
      try { const result = statements.map(s => s.execute()); database.exec("COMMIT"); return result; }
      catch (e) { database.exec("ROLLBACK"); throw e; }
    },
  };
}
