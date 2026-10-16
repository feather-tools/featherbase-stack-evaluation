import React, { useState } from "react";
import {
  View,
  FlatList,
  StyleSheet,
  Alert,
  TouchableOpacity,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { RootStackParamList } from "../navigation/types";
import { Button, Input, Modal, TaskItem, EmptyState } from "../components";
import {
  useTasks,
  createTask,
  updateTaskStatus,
  deleteTask,
} from "../hooks";
import { TaskStatus } from "../types";
import { colors, spacing } from "../utils/theme";

type Props = NativeStackScreenProps<RootStackParamList, "Tasks">;

export function TaskListScreen({ route, navigation }: Props) {
  const { projectId, projectName } = route.params;
  const { tasks, isLoading, error } = useTasks(projectId);
  const [showModal, setShowModal] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  React.useLayoutEffect(() => {
    navigation.setOptions({
      title: projectName,
      headerRight: () => (
        <TouchableOpacity
          onPress={() => navigation.navigate("Reports", { projectId, projectName })}
          style={{ marginRight: spacing.sm }}
        >
          <Ionicons name="stats-chart" size={22} color={colors.primary} />
        </TouchableOpacity>
      ),
    });
  }, [navigation, projectId, projectName]);

  const handleCreate = async () => {
    if (!title.trim()) {
      setFormError("Task title is required");
      return;
    }

    setSaving(true);
    try {
      await createTask(projectId, title.trim(), {
        description: description.trim() || undefined,
      });
      setShowModal(false);
      setTitle("");
      setDescription("");
    } catch (err: any) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleStatusToggle = async (task: any) => {
    const nextStatus: Record<TaskStatus, TaskStatus> = {
      todo: "in_progress",
      in_progress: "done",
      done: "todo",
    };
    await updateTaskStatus(task.id, nextStatus[task.status as TaskStatus]);
  };

  const handleTaskPress = (task: any) => {
    navigation.navigate("TaskDetail", {
      taskId: task.id,
      taskTitle: task.title,
    });
  };

  const handleTaskLongPress = (task: any) => {
    Alert.alert(task.title, "What would you like to do?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          Alert.alert(
            "Delete Task",
            "This will also delete all time logs. Continue?",
            [
              { text: "Cancel", style: "cancel" },
              {
                text: "Delete",
                style: "destructive",
                onPress: () => deleteTask(task.id),
              },
            ]
          );
        },
      },
    ]);
  };

  const getTotalMinutes = (task: any) => {
    return (task.timeLogs || []).reduce(
      (sum: number, log: any) => sum + log.minutes,
      0
    );
  };

  const renderTask = ({ item }: { item: any }) => (
    <TaskItem
      id={item.id}
      title={item.title}
      description={item.description}
      status={item.status as TaskStatus}
      dueDate={item.dueDate}
      totalMinutes={getTotalMinutes(item)}
      onPress={() => handleTaskPress(item)}
      onStatusToggle={() => handleStatusToggle(item)}
    />
  );

  if (error) {
    return (
      <View style={styles.container}>
        <EmptyState
          icon="alert-circle-outline"
          title="Failed to load tasks"
          description={error.message}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <FlatList
        data={tasks}
        keyExtractor={(item) => item.id}
        renderItem={renderTask}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          isLoading ? null : (
            <EmptyState
              icon="checkbox-outline"
              title="No tasks yet"
              description="Tap the + button to create your first task"
            />
          )
        }
      />

      <TouchableOpacity
        style={styles.fab}
        onPress={() => {
          setTitle("");
          setDescription("");
          setFormError("");
          setShowModal(true);
        }}
      >
        <Ionicons name="add" size={28} color={colors.surface} />
      </TouchableOpacity>

      <Modal
        visible={showModal}
        onClose={() => setShowModal(false)}
        title="New Task"
      >
        <Input
          label="Title"
          placeholder="Task title"
          value={title}
          onChangeText={setTitle}
          error={formError}
          autoFocus
        />
        <Input
          label="Description (optional)"
          placeholder="Brief description"
          value={description}
          onChangeText={setDescription}
          multiline
          numberOfLines={3}
        />
        <Button
          title={saving ? "Creating..." : "Create Task"}
          onPress={handleCreate}
          disabled={saving}
        />
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  list: {
    padding: spacing.md,
    flexGrow: 1,
  },
  fab: {
    position: "absolute",
    bottom: spacing.lg,
    right: spacing.lg,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
  },
});
