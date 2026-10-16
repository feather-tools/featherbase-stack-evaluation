import React, { useState } from "react";
import {
  View,
  FlatList,
  StyleSheet,
  Alert,
  TouchableOpacity,
  Text,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { RootStackParamList } from "../navigation/types";
import { Button, Input, Modal, ProjectItem, EmptyState } from "../components";
import {
  useProjects,
  createProject,
  updateProject,
  deleteProject,
  archiveProject,
} from "../hooks";
import { colors, spacing, fontSize } from "../utils/theme";

type Props = NativeStackScreenProps<RootStackParamList, "Projects">;

export function ProjectListScreen({ navigation }: Props) {
  const { projects, isLoading, error } = useProjects();
  const [showModal, setShowModal] = useState(false);
  const [editingProject, setEditingProject] = useState<any>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const handleOpenCreate = () => {
    setEditingProject(null);
    setName("");
    setDescription("");
    setFormError("");
    setShowModal(true);
  };

  const handleOpenEdit = (project: any) => {
    setEditingProject(project);
    setName(project.name);
    setDescription(project.description || "");
    setFormError("");
    setShowModal(true);
  };

  const handleSave = async () => {
    if (!name.trim()) {
      setFormError("Project name is required");
      return;
    }

    setSaving(true);
    try {
      if (editingProject) {
        await updateProject(editingProject.id, {
          name: name.trim(),
          description: description.trim() || undefined,
        });
      } else {
        await createProject(name.trim(), description.trim() || undefined);
      }
      setShowModal(false);
    } catch (err: any) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (project: any) => {
    Alert.alert(
      "Delete Project",
      `Are you sure you want to delete "${project.name}"? This will also delete all tasks and time logs.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => deleteProject(project.id),
        },
      ]
    );
  };

  const handleProjectPress = (project: any) => {
    navigation.navigate("Tasks", {
      projectId: project.id,
      projectName: project.name,
    });
  };

  const handleProjectLongPress = (project: any) => {
    Alert.alert(project.name, "What would you like to do?", [
      { text: "Cancel", style: "cancel" },
      { text: "Edit", onPress: () => handleOpenEdit(project) },
      {
        text: project.archived ? "Unarchive" : "Archive",
        onPress: () =>
          updateProject(project.id, { archived: !project.archived }),
      },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => handleDelete(project),
      },
    ]);
  };

  const renderProject = ({ item }: { item: any }) => {
    const tasks = item.tasks || [];
    const completedCount = tasks.filter((t: any) => t.status === "done").length;

    return (
      <ProjectItem
        id={item.id}
        name={item.name}
        description={item.description}
        taskCount={tasks.length}
        completedCount={completedCount}
        onPress={() => handleProjectPress(item)}
        onLongPress={() => handleProjectLongPress(item)}
      />
    );
  };

  if (error) {
    return (
      <View style={styles.container}>
        <EmptyState
          icon="alert-circle-outline"
          title="Failed to load projects"
          description={error.message}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Projects</Text>
        <TouchableOpacity
          style={styles.reportButton}
          onPress={() => navigation.navigate("Reports", {})}
        >
          <Ionicons name="stats-chart" size={20} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <FlatList
        data={projects}
        keyExtractor={(item) => item.id}
        renderItem={renderProject}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          isLoading ? null : (
            <EmptyState
              icon="folder-outline"
              title="No projects yet"
              description="Tap the + button to create your first project"
            />
          )
        }
      />

      <TouchableOpacity style={styles.fab} onPress={handleOpenCreate}>
        <Ionicons name="add" size={28} color={colors.surface} />
      </TouchableOpacity>

      <Modal
        visible={showModal}
        onClose={() => setShowModal(false)}
        title={editingProject ? "Edit Project" : "New Project"}
      >
        <Input
          label="Name"
          placeholder="Project name"
          value={name}
          onChangeText={setName}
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
          title={saving ? "Saving..." : "Save"}
          onPress={handleSave}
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
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  title: {
    fontSize: fontSize.xxl,
    fontWeight: "700",
    color: colors.text,
  },
  reportButton: {
    padding: spacing.sm,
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
