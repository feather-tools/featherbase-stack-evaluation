import React, { useState } from 'react';
import { View, StyleSheet, Text } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import 'react-native-get-random-values';
import { ProjectSidebar } from './src/components/ProjectSidebar';
import { TaskList } from './src/components/TaskList';
import { TaskDetail } from './src/components/TaskDetail';

export default function App() {
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);

  return (
    <View style={styles.container}>
      <StatusBar style="auto" />
      <ProjectSidebar
        selectedProjectId={selectedProjectId}
        onSelectProject={(projectId) => {
          setSelectedProjectId(projectId);
          setSelectedTaskId(null);
        }}
      />
      <TaskList
        projectId={selectedProjectId}
        onSelectTask={setSelectedTaskId}
      />
      {selectedTaskId && (
        <TaskDetail
          taskId={selectedTaskId}
          onClose={() => setSelectedTaskId(null)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: '#fff',
  },
});
