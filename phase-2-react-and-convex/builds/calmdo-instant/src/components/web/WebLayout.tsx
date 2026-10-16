import React, { useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, TextInput } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  useProjects,
  createProject,
  updateProject,
  deleteProject,
  archiveProject,
  useTasks,
  createTask,
  updateTaskStatus,
  deleteTask,
  useTask,
  updateTask,
  useTimeLogs,
  createTimeLog,
  deleteTimeLog,
  useProjectReport,
} from "../../hooks";
import { TaskStatus } from "../../types";
import { formatMinutes, formatDate } from "../../utils/formatting";

const colors = {
  primary: "#3b82f6",
  primaryHover: "#2563eb",
  danger: "#ef4444",
  success: "#22c55e",
  warning: "#f59e0b",
  background: "#f8fafc",
  surface: "#ffffff",
  text: "#1e293b",
  textSecondary: "#64748b",
  textLight: "#94a3b8",
  border: "#e2e8f0",
  sidebarBg: "#1e293b",
  sidebarText: "#ffffff",
  sidebarHover: "#334155",
};

const statusColors: Record<TaskStatus, string> = {
  todo: colors.textSecondary,
  in_progress: colors.warning,
  done: colors.success,
};

export function WebLayout() {
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [showNewProject, setShowNewProject] = useState(false);
  const [showNewTask, setShowNewTask] = useState(false);
  const [showLogTime, setShowLogTime] = useState(false);
  const [showEditTask, setShowEditTask] = useState(false);

  // Form states
  const [newProjectName, setNewProjectName] = useState("");
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [logMinutes, setLogMinutes] = useState("");
  const [logNote, setLogNote] = useState("");
  const [editTaskTitle, setEditTaskTitle] = useState("");
  const [editTaskDescription, setEditTaskDescription] = useState("");

  const { projects } = useProjects();
  const { tasks } = useTasks(selectedProjectId);
  const { task: selectedTask } = useTask(selectedTaskId);
  const { timeLogs } = useTimeLogs(selectedTaskId);
  const { report } = useProjectReport(selectedProjectId);

  const selectedProject = projects.find((p) => p.id === selectedProjectId);

  const handleCreateProject = async () => {
    if (!newProjectName.trim()) return;
    const id = await createProject(newProjectName);
    setNewProjectName("");
    setShowNewProject(false);
    setSelectedProjectId(id);
  };

  const handleCreateTask = async () => {
    if (!newTaskTitle.trim() || !selectedProjectId) return;
    const id = await createTask(selectedProjectId, newTaskTitle);
    setNewTaskTitle("");
    setShowNewTask(false);
    setSelectedTaskId(id);
  };

  const handleLogTime = async () => {
    if (!logMinutes || !selectedTaskId) return;
    await createTimeLog(selectedTaskId, parseInt(logMinutes, 10), { note: logNote || undefined });
    setLogMinutes("");
    setLogNote("");
    setShowLogTime(false);
  };

  const handleStatusChange = async (taskId: string, currentStatus: TaskStatus) => {
    const next: Record<TaskStatus, TaskStatus> = {
      todo: "in_progress",
      in_progress: "done",
      done: "todo",
    };
    await updateTaskStatus(taskId, next[currentStatus]);
  };

  const handleDeleteProject = async () => {
    if (!selectedProjectId) return;
    if (confirm("Delete this project and all its tasks?")) {
      await deleteProject(selectedProjectId);
      setSelectedProjectId(null);
      setSelectedTaskId(null);
    }
  };

  const handleDeleteTask = async () => {
    if (!selectedTaskId) return;
    if (confirm("Delete this task and all its time logs?")) {
      await deleteTask(selectedTaskId);
      setSelectedTaskId(null);
    }
  };

  const handleEditTask = async () => {
    if (!selectedTaskId || !editTaskTitle.trim()) return;
    await updateTask(selectedTaskId, {
      title: editTaskTitle,
      description: editTaskDescription || undefined,
    });
    setShowEditTask(false);
  };

  const openEditTask = () => {
    if (selectedTask) {
      setEditTaskTitle(selectedTask.title);
      setEditTaskDescription(selectedTask.description || "");
      setShowEditTask(true);
    }
  };

  const totalMinutes = timeLogs.reduce((sum, log) => sum + Number(log.minutes), 0);

  return (
    <View style={styles.container}>
      {/* Left Sidebar - Projects */}
      <View style={styles.sidebar}>
        <View style={styles.sidebarHeader}>
          <Text style={styles.sidebarTitle}>Projects</Text>
          <TouchableOpacity
            style={styles.newButton}
            onPress={() => setShowNewProject(true)}
          >
            <Text style={styles.newButtonText}>+ New</Text>
          </TouchableOpacity>
        </View>

        {showNewProject && (
          <View style={styles.inlineForm}>
            <TextInput
              style={styles.inlineInput}
              placeholder="Project name"
              placeholderTextColor={colors.textLight}
              value={newProjectName}
              onChangeText={setNewProjectName}
              onSubmitEditing={handleCreateProject}
              autoFocus
            />
            <View style={styles.inlineButtons}>
              <TouchableOpacity onPress={handleCreateProject} style={styles.inlineSubmit}>
                <Text style={styles.inlineSubmitText}>Create</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setShowNewProject(false)}>
                <Text style={styles.inlineCancelText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        <ScrollView style={styles.projectList}>
          {projects.map((project) => (
            <TouchableOpacity
              key={project.id}
              style={[
                styles.projectItem,
                selectedProjectId === project.id && styles.projectItemActive,
              ]}
              onPress={() => {
                setSelectedProjectId(project.id);
                setSelectedTaskId(null);
              }}
            >
              <Text
                style={[
                  styles.projectName,
                  selectedProjectId === project.id && styles.projectNameActive,
                ]}
                numberOfLines={1}
              >
                {project.name}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Middle Panel - Tasks */}
      <View style={styles.middle}>
        {selectedProject ? (
          <>
            <View style={styles.panelHeader}>
              <Text style={styles.panelTitle}>{selectedProject.name}</Text>
              <View style={styles.headerActions}>
                <TouchableOpacity onPress={() => archiveProject(selectedProjectId!)}>
                  <Text style={styles.actionLink}>Archive</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={handleDeleteProject}>
                  <Text style={[styles.actionLink, styles.dangerLink]}>Delete</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.taskHeader}>
              <Text style={styles.taskHeaderTitle}>Tasks</Text>
              <TouchableOpacity
                style={styles.addTaskButton}
                onPress={() => setShowNewTask(true)}
              >
                <Text style={styles.addTaskText}>+ Add Task</Text>
              </TouchableOpacity>
            </View>

            {showNewTask && (
              <View style={styles.newTaskForm}>
                <TextInput
                  style={styles.taskInput}
                  placeholder="Task title"
                  placeholderTextColor={colors.textLight}
                  value={newTaskTitle}
                  onChangeText={setNewTaskTitle}
                  onSubmitEditing={handleCreateTask}
                  autoFocus
                />
                <View style={styles.inlineButtons}>
                  <TouchableOpacity onPress={handleCreateTask} style={styles.inlineSubmit}>
                    <Text style={styles.inlineSubmitText}>Create</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setShowNewTask(false)}>
                    <Text style={styles.inlineCancelText}>Cancel</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <ScrollView style={styles.taskList}>
              {tasks.map((task) => (
                <TouchableOpacity
                  key={task.id}
                  style={[
                    styles.taskItem,
                    selectedTaskId === task.id && styles.taskItemActive,
                  ]}
                  onPress={() => setSelectedTaskId(task.id)}
                >
                  <TouchableOpacity
                    style={[
                      styles.statusDot,
                      { backgroundColor: statusColors[task.status as TaskStatus] },
                    ]}
                    onPress={() => handleStatusChange(task.id, task.status as TaskStatus)}
                  />
                  <View style={styles.taskContent}>
                    <Text
                      style={[
                        styles.taskTitle,
                        task.status === "done" && styles.taskTitleDone,
                      ]}
                      numberOfLines={1}
                    >
                      {task.title}
                    </Text>
                    <View style={styles.taskMeta}>
                      <View
                        style={[
                          styles.statusBadge,
                          { backgroundColor: statusColors[task.status as TaskStatus] + "20" },
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusText,
                            { color: statusColors[task.status as TaskStatus] },
                          ]}
                        >
                          {task.status.replace("_", " ")}
                        </Text>
                      </View>
                      {(task.timeLogs?.length || 0) > 0 && (
                        <Text style={styles.taskTime}>
                          {formatMinutes(
                            (task.timeLogs || []).reduce(
                              (sum: number, l: any) => sum + Number(l.minutes),
                              0
                            )
                          )}
                        </Text>
                      )}
                    </View>
                  </View>
                </TouchableOpacity>
              ))}

              {tasks.length === 0 && (
                <Text style={styles.emptyText}>No tasks yet</Text>
              )}
            </ScrollView>
          </>
        ) : (
          <View style={styles.emptyState}>
            <Ionicons name="folder-outline" size={48} color={colors.textLight} />
            <Text style={styles.emptyStateText}>Select a project</Text>
          </View>
        )}
      </View>

      {/* Right Panel - Task Detail */}
      <View style={styles.right}>
        {selectedTask ? (
          <ScrollView>
            <View style={styles.detailHeader}>
              <Text style={styles.detailTitle}>{selectedTask.title}</Text>
              <View style={styles.detailActions}>
                <TouchableOpacity onPress={openEditTask}>
                  <Text style={styles.actionLink}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={handleDeleteTask}>
                  <Text style={[styles.actionLink, styles.dangerLink]}>Delete</Text>
                </TouchableOpacity>
              </View>
            </View>

            {showEditTask && (
              <View style={styles.editForm}>
                <TextInput
                  style={styles.taskInput}
                  placeholder="Title"
                  value={editTaskTitle}
                  onChangeText={setEditTaskTitle}
                />
                <TextInput
                  style={[styles.taskInput, styles.textArea]}
                  placeholder="Description"
                  value={editTaskDescription}
                  onChangeText={setEditTaskDescription}
                  multiline
                />
                <View style={styles.inlineButtons}>
                  <TouchableOpacity onPress={handleEditTask} style={styles.inlineSubmit}>
                    <Text style={styles.inlineSubmitText}>Save</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setShowEditTask(false)}>
                    <Text style={styles.inlineCancelText}>Cancel</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <View style={styles.statusSection}>
              <Text style={styles.sectionLabel}>Status</Text>
              <View
                style={[
                  styles.statusBadge,
                  { backgroundColor: statusColors[selectedTask.status as TaskStatus] + "20" },
                ]}
              >
                <Text
                  style={[
                    styles.statusText,
                    { color: statusColors[selectedTask.status as TaskStatus] },
                  ]}
                >
                  {selectedTask.status.replace("_", " ")}
                </Text>
              </View>
            </View>

            {selectedTask.description && (
              <View style={styles.descSection}>
                <Text style={styles.sectionLabel}>Description</Text>
                <Text style={styles.description}>{selectedTask.description}</Text>
              </View>
            )}

            <View style={styles.timeSection}>
              <View style={styles.timeSectionHeader}>
                <Text style={styles.sectionLabel}>Time Logs</Text>
                <TouchableOpacity
                  style={styles.logTimeButton}
                  onPress={() => setShowLogTime(true)}
                >
                  <Text style={styles.logTimeText}>+ Log Time</Text>
                </TouchableOpacity>
              </View>

              {showLogTime && (
                <View style={styles.logTimeForm}>
                  <TextInput
                    style={styles.minutesInput}
                    placeholder="Minutes"
                    placeholderTextColor={colors.textLight}
                    value={logMinutes}
                    onChangeText={setLogMinutes}
                    keyboardType="numeric"
                    autoFocus
                  />
                  <TextInput
                    style={styles.noteInput}
                    placeholder="Note (optional)"
                    placeholderTextColor={colors.textLight}
                    value={logNote}
                    onChangeText={setLogNote}
                  />
                  <View style={styles.inlineButtons}>
                    <TouchableOpacity onPress={handleLogTime} style={styles.inlineSubmit}>
                      <Text style={styles.inlineSubmitText}>Save</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setShowLogTime(false)}>
                      <Text style={styles.inlineCancelText}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {timeLogs.map((log) => (
                <View key={log.id} style={styles.timeLogItem}>
                  <View style={styles.timeLogContent}>
                    <Text style={styles.timeLogMinutes}>
                      {formatMinutes(Number(log.minutes))}
                    </Text>
                    {log.note && (
                      <Text style={styles.timeLogNote}> - {log.note}</Text>
                    )}
                    <Text style={styles.timeLogDate}>
                      {formatDate(Number(log.date))}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => deleteTimeLog(log.id)}>
                    <Ionicons name="close" size={16} color={colors.textLight} />
                  </TouchableOpacity>
                </View>
              ))}

              {timeLogs.length > 0 && (
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>Total:</Text>
                  <Text style={styles.totalValue}>{formatMinutes(totalMinutes)}</Text>
                </View>
              )}

              {timeLogs.length === 0 && !showLogTime && (
                <Text style={styles.emptyText}>No time logged yet</Text>
              )}
            </View>
          </ScrollView>
        ) : (
          <View style={styles.emptyState}>
            <Ionicons name="checkbox-outline" size={48} color={colors.textLight} />
            <Text style={styles.emptyStateText}>Select a task</Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: "row",
    backgroundColor: colors.background,
  },
  // Sidebar
  sidebar: {
    width: 220,
    backgroundColor: colors.sidebarBg,
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },
  sidebarHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.sidebarHover,
  },
  sidebarTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.sidebarText,
  },
  newButton: {
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  newButtonText: {
    color: "#fff",
    fontSize: 13,
    fontWeight: "500",
  },
  projectList: {
    flex: 1,
  },
  projectItem: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderLeftWidth: 3,
    borderLeftColor: "transparent",
  },
  projectItemActive: {
    backgroundColor: colors.primary,
    borderLeftColor: "#fff",
  },
  projectName: {
    color: colors.sidebarText,
    fontSize: 14,
  },
  projectNameActive: {
    fontWeight: "600",
  },
  // Middle panel
  middle: {
    width: 380,
    backgroundColor: colors.surface,
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },
  panelHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  panelTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: colors.text,
  },
  headerActions: {
    flexDirection: "row",
    gap: 12,
  },
  actionLink: {
    color: colors.primary,
    fontSize: 13,
  },
  dangerLink: {
    color: colors.danger,
  },
  taskHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 16,
    paddingTop: 12,
    paddingBottom: 8,
  },
  taskHeaderTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.textSecondary,
  },
  addTaskButton: {
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  addTaskText: {
    color: "#fff",
    fontSize: 13,
    fontWeight: "500",
  },
  taskList: {
    flex: 1,
    paddingHorizontal: 12,
  },
  taskItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    padding: 12,
    marginBottom: 8,
    backgroundColor: colors.background,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "transparent",
  },
  taskItemActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary + "08",
  },
  statusDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    marginRight: 12,
    marginTop: 3,
  },
  taskContent: {
    flex: 1,
  },
  taskTitle: {
    fontSize: 14,
    fontWeight: "500",
    color: colors.text,
    marginBottom: 4,
  },
  taskTitleDone: {
    textDecorationLine: "line-through",
    color: colors.textSecondary,
  },
  taskMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 11,
    fontWeight: "500",
  },
  taskTime: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  // Right panel
  right: {
    flex: 1,
    backgroundColor: colors.surface,
    padding: 20,
  },
  detailHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    marginBottom: 20,
  },
  detailTitle: {
    fontSize: 20,
    fontWeight: "600",
    color: colors.text,
    flex: 1,
  },
  detailActions: {
    flexDirection: "row",
    gap: 12,
  },
  statusSection: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 20,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.textSecondary,
  },
  descSection: {
    marginBottom: 20,
  },
  description: {
    fontSize: 14,
    color: colors.text,
    marginTop: 8,
    lineHeight: 20,
  },
  timeSection: {
    marginTop: 8,
  },
  timeSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  logTimeButton: {
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  logTimeText: {
    color: "#fff",
    fontSize: 13,
    fontWeight: "500",
  },
  timeLogItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  timeLogContent: {
    flex: 1,
  },
  timeLogMinutes: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.text,
  },
  timeLogNote: {
    fontSize: 14,
    color: colors.textSecondary,
  },
  timeLogDate: {
    fontSize: 12,
    color: colors.textLight,
    marginTop: 2,
  },
  totalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 12,
    marginTop: 8,
  },
  totalLabel: {
    fontSize: 14,
    fontWeight: "500",
    color: colors.textSecondary,
  },
  totalValue: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.text,
  },
  // Forms
  inlineForm: {
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.sidebarHover,
  },
  inlineInput: {
    backgroundColor: colors.sidebarHover,
    color: colors.sidebarText,
    padding: 10,
    borderRadius: 6,
    fontSize: 14,
    marginBottom: 8,
  },
  inlineButtons: {
    flexDirection: "row",
    gap: 12,
  },
  inlineSubmit: {
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  inlineSubmitText: {
    color: "#fff",
    fontSize: 13,
    fontWeight: "500",
  },
  inlineCancelText: {
    color: colors.textLight,
    fontSize: 13,
    paddingVertical: 6,
  },
  newTaskForm: {
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  taskInput: {
    backgroundColor: colors.background,
    padding: 10,
    borderRadius: 6,
    fontSize: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  textArea: {
    minHeight: 80,
    textAlignVertical: "top",
  },
  editForm: {
    marginBottom: 20,
    padding: 12,
    backgroundColor: colors.background,
    borderRadius: 8,
  },
  logTimeForm: {
    marginBottom: 16,
    padding: 12,
    backgroundColor: colors.background,
    borderRadius: 8,
  },
  minutesInput: {
    backgroundColor: colors.surface,
    padding: 10,
    borderRadius: 6,
    fontSize: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.border,
    width: 100,
  },
  noteInput: {
    backgroundColor: colors.surface,
    padding: 10,
    borderRadius: 6,
    fontSize: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  // Empty states
  emptyState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyStateText: {
    fontSize: 16,
    color: colors.textLight,
    marginTop: 12,
  },
  emptyText: {
    fontSize: 14,
    color: colors.textLight,
    textAlign: "center",
    paddingVertical: 20,
  },
});
