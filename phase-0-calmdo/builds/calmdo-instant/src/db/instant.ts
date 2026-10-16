import { init, i } from "@instantdb/react-native";

// InstantDB App ID
const APP_ID = "YOUR_INSTANTDB_APP_ID"; // placeholder: the original app id was removed for publication

// Define the schema
const schema = i.schema({
  entities: {
    projects: i.entity({
      name: i.string(),
      description: i.string().optional(),
      archived: i.boolean(),
      createdAt: i.date(),
      updatedAt: i.date(),
    }),
    tasks: i.entity({
      title: i.string(),
      description: i.string().optional(),
      status: i.string(), // "todo" | "in_progress" | "done"
      priority: i.number(),
      dueDate: i.date().optional(),
      createdAt: i.date(),
      updatedAt: i.date(),
    }),
    timeLogs: i.entity({
      minutes: i.number(),
      note: i.string().optional(),
      date: i.date(),
      createdAt: i.date(),
      updatedAt: i.date(),
    }),
  },
  links: {
    projectTasks: {
      forward: { on: "projects", has: "many", label: "tasks" },
      reverse: { on: "tasks", has: "one", label: "project" },
    },
    taskTimeLogs: {
      forward: { on: "tasks", has: "many", label: "timeLogs" },
      reverse: { on: "timeLogs", has: "one", label: "task" },
    },
  },
});

// Initialize InstantDB
export const db = init({ appId: APP_ID, schema });

// Export types from schema
export type Schema = typeof schema;
export type Project = Schema["entities"]["projects"];
export type Task = Schema["entities"]["tasks"];
export type TimeLog = Schema["entities"]["timeLogs"];

// Task status type
export type TaskStatus = "todo" | "in_progress" | "done";

// Helper to generate timestamps
export const now = () => new Date().getTime();
