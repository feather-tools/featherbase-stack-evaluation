export const validateProjectName = (name: string): string | null => {
  if (!name || name.trim().length === 0) {
    return 'Project name is required';
  }
  if (name.length > 200) {
    return 'Project name must be 200 characters or less';
  }
  return null;
};

export const validateTaskTitle = (title: string): string | null => {
  if (!title || title.trim().length === 0) {
    return 'Task title is required';
  }
  if (title.length > 200) {
    return 'Task title must be 200 characters or less';
  }
  return null;
};

export const validateTimeLogMinutes = (minutes: number): string | null => {
  if (!Number.isInteger(minutes) || minutes <= 0) {
    return 'Minutes must be a positive integer';
  }
  return null;
};

