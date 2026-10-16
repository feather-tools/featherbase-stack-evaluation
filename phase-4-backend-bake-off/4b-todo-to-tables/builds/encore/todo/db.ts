import { SQLDatabase } from "encore.dev/storage/sqldb";

// One database for todos and accounts: attribution joins them.
export const db = new SQLDatabase("todo", { migrations: "./migrations" });
