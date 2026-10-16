import { InstaQLEntity } from '@instantdb/react-native';
import { schema } from './schema';

export type Project = InstaQLEntity<typeof schema, 'projects'>;
export type Task = InstaQLEntity<typeof schema, 'tasks'>;
export type TimeLog = InstaQLEntity<typeof schema, 'time_logs'>;

export type TaskStatus = 'todo' | 'in_progress' | 'done';

