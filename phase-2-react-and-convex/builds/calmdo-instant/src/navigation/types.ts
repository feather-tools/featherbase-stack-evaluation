export type RootStackParamList = {
  Projects: undefined;
  Tasks: {
    projectId: string;
    projectName: string;
  };
  TaskDetail: {
    taskId: string;
    taskTitle: string;
  };
  Reports: {
    projectId?: string;
    projectName?: string;
  };
};

declare global {
  namespace ReactNavigation {
    interface RootParamList extends RootStackParamList {}
  }
}
