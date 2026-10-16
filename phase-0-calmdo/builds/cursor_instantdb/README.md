# To-Do Application with InstantDB

A React Native application for managing projects, tasks, and time tracking using InstantDB.

## Features

- **Project Management**
  - Create, update, and delete projects
  - Archive projects
  - Project sidebar navigation

- **Task Management**
  - Create tasks within projects
  - Task status: todo, in_progress, done
  - Task priority and due dates
  - Task reordering and status transitions

- **Time Tracking**
  - Log time against tasks
  - Edit and delete time logs
  - View time logs chronologically

- **Reporting**
  - Project-level: Total minutes across all tasks
  - Task-level: Total minutes per task
  - Time logs grouped by day or week

- **Validations**
  - Project name: required, max 200 chars
  - Task title: required, max 200 chars
  - TimeLog minutes: positive integer
  - Cascading deletes (deleting project deletes tasks and time logs)

## Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure InstantDB:**
   - Create an account at [instantdb.com](https://www.instantdb.com)
   - Create a new app and get your APP_ID
   - Create a `.env` file in the root directory:
     ```
     EXPO_PUBLIC_INSTANT_APP_ID=your_app_id_here
     ```
   - Or update `src/db.ts` with your APP_ID directly

3. **Run the app:**
   ```bash
   npm start
   ```

   Then:
   - Press `i` for iOS simulator
   - Press `a` for Android emulator
   - Scan QR code with Expo Go app on your phone

## Project Structure

```
├── src/
│   ├── components/          # React components
│   │   ├── ProjectSidebar.tsx
│   │   ├── TaskList.tsx
│   │   └── TaskDetail.tsx
│   ├── utils/               # Utility functions
│   │   ├── validations.ts   # Validation logic
│   │   ├── projects.ts      # Project CRUD operations
│   │   ├── tasks.ts         # Task CRUD operations
│   │   ├── timeLogs.ts      # TimeLog CRUD operations
│   │   ├── reports.ts        # Reporting functions
│   │   └── __tests__/       # Unit tests
│   ├── schema.ts            # InstantDB schema
│   ├── db.ts                # Database initialization
│   └── types.ts             # TypeScript types
├── App.tsx                  # Main app component
└── package.json
```

## Testing

Run unit tests:
```bash
npm test
```

### Test Coverage

- **Validation Logic**: Tests for project name, task title, and time log minutes validation
- **Reporting Queries**: Tests for calculating totals, grouping, and filtering
- **Task Status Transitions**: Handled through UI interactions

### E2E Testing

For end-to-end testing, you'll need:
1. A running InstantDB instance
2. E2E testing framework (e.g., Detox, Maestro)

E2E test scenarios:
1. Create project → create task → complete task
2. Log time → verify reports update
3. Delete project → verify cascading deletes

## User Journeys

### 1. Create a Project
- Click the "+" button in the sidebar
- Enter project name (required) and description (optional)
- Click "Create"

### 2. Create Tasks
- Select a project from the sidebar
- Click the "+" button in the task list
- Enter task title (required) and description (optional)
- Click "Create"

### 3. Mark Task as Complete
- Click on a task to open details
- Click the status button to cycle through: todo → in_progress → done
- Or click the status circle in the task list

### 4. Log Time
- Open a task detail view
- Click "+ Log Time"
- Enter minutes (required) and note (optional)
- Click "Save"

### 5. View Reports
- Project-level: Total minutes shown in task detail view
- Task-level: Total minutes and list of time logs in task detail view

## Schema

### Projects
- `id` (uuid)
- `name` (string, required, max 200)
- `description` (string, optional)
- `archived` (boolean, default false)
- `created_at`, `updated_at` (timestamp)

### Tasks
- `id` (uuid)
- `project_id` (foreign key, required)
- `title` (string, required, max 200)
- `description` (string, optional)
- `status` (enum: todo | in_progress | done, default: todo)
- `priority` (integer, default 0)
- `due_date` (timestamp, optional)
- `created_at`, `updated_at` (timestamp)

### TimeLogs
- `id` (uuid)
- `task_id` (foreign key, required)
- `minutes` (integer > 0, required)
- `note` (string, optional)
- `date` (timestamp, default now)
- `created_at`, `updated_at` (timestamp)

## Notes

- Single-user application (no multi-user support)
- No offline mode (requires internet connectivity)
- Real-time updates via InstantDB
- All timestamps in UTC
- Cascading deletes: Deleting a project deletes all associated tasks and time logs
- Deleting a task deletes all associated time logs

## License

Private project

