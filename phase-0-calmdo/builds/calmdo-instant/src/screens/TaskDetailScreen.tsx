import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Alert,
  TouchableOpacity,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { RootStackParamList } from "../navigation/types";
import {
  Button,
  Input,
  Modal,
  StatusBadge,
  TimeLogItem,
  EmptyState,
} from "../components";
import { useTask, updateTask, updateTaskStatus } from "../hooks";
import { useTimeLogs, createTimeLog, updateTimeLog, deleteTimeLog } from "../hooks";
import { TaskStatus } from "../types";
import { formatMinutes, formatDate } from "../utils/formatting";
import { colors, spacing, borderRadius, fontSize, statusLabels } from "../utils/theme";

type Props = NativeStackScreenProps<RootStackParamList, "TaskDetail">;

export function TaskDetailScreen({ route, navigation }: Props) {
  const { taskId, taskTitle } = route.params;
  const { task, isLoading, error } = useTask(taskId);
  const { timeLogs } = useTimeLogs(taskId);

  const [showEditModal, setShowEditModal] = useState(false);
  const [showTimeLogModal, setShowTimeLogModal] = useState(false);
  const [editingTimeLog, setEditingTimeLog] = useState<any>(null);

  // Edit task form
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [editError, setEditError] = useState("");
  const [saving, setSaving] = useState(false);

  // Time log form
  const [minutes, setMinutes] = useState("");
  const [note, setNote] = useState("");
  const [timeLogError, setTimeLogError] = useState("");

  React.useLayoutEffect(() => {
    navigation.setOptions({
      title: taskTitle,
      headerRight: () => (
        <TouchableOpacity
          onPress={handleOpenEdit}
          style={{ marginRight: spacing.sm }}
        >
          <Ionicons name="pencil" size={20} color={colors.primary} />
        </TouchableOpacity>
      ),
    });
  }, [navigation, taskTitle]);

  const handleOpenEdit = () => {
    if (task) {
      setTitle(task.title);
      setDescription(task.description || "");
      setEditError("");
      setShowEditModal(true);
    }
  };

  const handleSaveEdit = async () => {
    if (!title.trim()) {
      setEditError("Task title is required");
      return;
    }

    setSaving(true);
    try {
      await updateTask(taskId, {
        title: title.trim(),
        description: description.trim() || undefined,
      });
      setShowEditModal(false);
      navigation.setOptions({ title: title.trim() });
    } catch (err: any) {
      setEditError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (newStatus: TaskStatus) => {
    await updateTaskStatus(taskId, newStatus);
  };

  const handleOpenTimeLog = (timeLog?: any) => {
    if (timeLog) {
      setEditingTimeLog(timeLog);
      setMinutes(timeLog.minutes.toString());
      setNote(timeLog.note || "");
    } else {
      setEditingTimeLog(null);
      setMinutes("");
      setNote("");
    }
    setTimeLogError("");
    setShowTimeLogModal(true);
  };

  const handleSaveTimeLog = async () => {
    const mins = parseInt(minutes, 10);
    if (isNaN(mins) || mins <= 0) {
      setTimeLogError("Please enter a valid number of minutes");
      return;
    }

    setSaving(true);
    try {
      if (editingTimeLog) {
        await updateTimeLog(editingTimeLog.id, {
          minutes: mins,
          note: note.trim() || undefined,
        });
      } else {
        await createTimeLog(taskId, mins, {
          note: note.trim() || undefined,
        });
      }
      setShowTimeLogModal(false);
    } catch (err: any) {
      setTimeLogError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTimeLog = (timeLog: any) => {
    Alert.alert(
      "Delete Time Log",
      "Are you sure you want to delete this time log?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => deleteTimeLog(timeLog.id),
        },
      ]
    );
  };

  const totalMinutes = timeLogs.reduce((sum, log) => sum + log.minutes, 0);

  if (error) {
    return (
      <View style={styles.container}>
        <EmptyState
          icon="alert-circle-outline"
          title="Failed to load task"
          description={error.message}
        />
      </View>
    );
  }

  if (!task && !isLoading) {
    return (
      <View style={styles.container}>
        <EmptyState icon="help-circle-outline" title="Task not found" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        {/* Status Section */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Status</Text>
          <View style={styles.statusRow}>
            {(["todo", "in_progress", "done"] as TaskStatus[]).map((status) => (
              <TouchableOpacity
                key={status}
                style={[
                  styles.statusButton,
                  task?.status === status && styles.statusButtonActive,
                ]}
                onPress={() => handleStatusChange(status)}
              >
                <Text
                  style={[
                    styles.statusButtonText,
                    task?.status === status && styles.statusButtonTextActive,
                  ]}
                >
                  {statusLabels[status]}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Description */}
        {task?.description && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Description</Text>
            <Text style={styles.description}>{task.description}</Text>
          </View>
        )}

        {/* Time Summary */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Time Logged</Text>
            <Text style={styles.totalTime}>{formatMinutes(totalMinutes)}</Text>
          </View>
        </View>

        {/* Time Logs */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Time Entries</Text>
            <TouchableOpacity
              onPress={() => handleOpenTimeLog()}
              style={styles.addButton}
            >
              <Ionicons name="add" size={20} color={colors.primary} />
              <Text style={styles.addButtonText}>Log Time</Text>
            </TouchableOpacity>
          </View>

          {timeLogs.length === 0 ? (
            <Text style={styles.emptyText}>No time logged yet</Text>
          ) : (
            timeLogs.map((log) => (
              <TimeLogItem
                key={log.id}
                id={log.id}
                minutes={Number(log.minutes)}
                note={log.note}
                date={Number(log.date)}
                onEdit={() => handleOpenTimeLog(log)}
                onDelete={() => handleDeleteTimeLog(log)}
              />
            ))
          )}
        </View>
      </ScrollView>

      {/* Edit Task Modal */}
      <Modal
        visible={showEditModal}
        onClose={() => setShowEditModal(false)}
        title="Edit Task"
      >
        <Input
          label="Title"
          placeholder="Task title"
          value={title}
          onChangeText={setTitle}
          error={editError}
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
          title={saving ? "Saving..." : "Save Changes"}
          onPress={handleSaveEdit}
          disabled={saving}
        />
      </Modal>

      {/* Time Log Modal */}
      <Modal
        visible={showTimeLogModal}
        onClose={() => setShowTimeLogModal(false)}
        title={editingTimeLog ? "Edit Time Log" : "Log Time"}
      >
        <Input
          label="Minutes"
          placeholder="Enter minutes"
          value={minutes}
          onChangeText={setMinutes}
          keyboardType="numeric"
          error={timeLogError}
          autoFocus
        />
        <Input
          label="Note (optional)"
          placeholder="What did you work on?"
          value={note}
          onChangeText={setNote}
          multiline
          numberOfLines={2}
        />
        <Button
          title={saving ? "Saving..." : "Save"}
          onPress={handleSaveTimeLog}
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
  scroll: {
    flex: 1,
  },
  content: {
    padding: spacing.md,
  },
  section: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    color: colors.textSecondary,
    marginBottom: spacing.sm,
    textTransform: "uppercase",
  },
  statusRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  statusButton: {
    flex: 1,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
  },
  statusButtonActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  statusButtonText: {
    fontSize: fontSize.sm,
    fontWeight: "500",
    color: colors.textSecondary,
  },
  statusButtonTextActive: {
    color: colors.surface,
  },
  description: {
    fontSize: fontSize.md,
    color: colors.text,
    lineHeight: 22,
  },
  totalTime: {
    fontSize: fontSize.xl,
    fontWeight: "700",
    color: colors.primary,
  },
  addButton: {
    flexDirection: "row",
    alignItems: "center",
  },
  addButtonText: {
    fontSize: fontSize.sm,
    fontWeight: "500",
    color: colors.primary,
    marginLeft: spacing.xs,
  },
  emptyText: {
    fontSize: fontSize.sm,
    color: colors.textLight,
    textAlign: "center",
    paddingVertical: spacing.lg,
  },
});
