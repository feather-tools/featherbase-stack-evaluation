import { i } from '@instantdb/react-native';

export const schema = i.schema({
  entities: {
    projects: i.entity({
      name: i.string(),
      description: i.string().optional(),
      archived: i.boolean().indexed().optional(),
      created_at: i.number().indexed().optional(),
      updated_at: i.number().optional(),
    }),
    tasks: i.entity({
      project_id: i.string().indexed(),
      title: i.string(),
      description: i.string().optional(),
      status: i.string().indexed().optional(),
      priority: i.number().indexed().optional(),
      due_date: i.number().indexed().optional(),
      created_at: i.number().indexed().optional(),
      updated_at: i.number().optional(),
    }),
    time_logs: i.entity({
      task_id: i.string().indexed(),
      minutes: i.number(),
      note: i.string().optional(),
      date: i.number().indexed().optional(),
      created_at: i.number().indexed().optional(),
      updated_at: i.number().optional(),
    }),
  },
});

