import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { RootStackParamList } from "../navigation/types";
import { EmptyState } from "../components";
import { useProjectReport, useOverallReport } from "../hooks";
import { formatMinutes, formatDate } from "../utils/formatting";
import { colors, spacing, borderRadius, fontSize } from "../utils/theme";

type Props = NativeStackScreenProps<RootStackParamList, "Reports">;

type ViewMode = "daily" | "weekly";

export function ReportsScreen({ route }: Props) {
  const { projectId, projectName } = route.params || {};
  const [viewMode, setViewMode] = useState<ViewMode>("daily");

  // Use project report if projectId provided, otherwise overall report
  const { report: projectReport, isLoading: projectLoading } = useProjectReport(
    projectId || null
  );
  const { report: overallReport, isLoading: overallLoading } = useOverallReport();

  const isProjectView = !!projectId;
  const isLoading = isProjectView ? projectLoading : overallLoading;

  const renderStatCard = (
    icon: keyof typeof Ionicons.glyphMap,
    label: string,
    value: string | number,
    color = colors.primary
  ) => (
    <View style={styles.statCard}>
      <View style={[styles.statIcon, { backgroundColor: color + "15" }]}>
        <Ionicons name={icon} size={20} color={color} />
      </View>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );

  const renderTimeEntry = (date: string, minutes: number) => (
    <View key={date} style={styles.timeEntry}>
      <Text style={styles.timeEntryDate}>{formatDate(new Date(date).getTime())}</Text>
      <Text style={styles.timeEntryValue}>{formatMinutes(minutes)}</Text>
    </View>
  );

  if (isLoading) {
    return (
      <View style={styles.container}>
        <Text style={styles.loadingText}>Loading...</Text>
      </View>
    );
  }

  // Overall report view
  if (!isProjectView) {
    return (
      <ScrollView style={styles.container}>
        <View style={styles.content}>
          <Text style={styles.pageTitle}>Overview</Text>

          <View style={styles.statsGrid}>
            {renderStatCard("folder-outline", "Projects", overallReport.projectCount)}
            {renderStatCard("checkbox-outline", "Total Tasks", overallReport.totalTasks)}
            {renderStatCard(
              "checkmark-circle",
              "Completed",
              overallReport.completedTasks,
              colors.success
            )}
            {renderStatCard(
              "time",
              "Time Logged",
              formatMinutes(overallReport.totalMinutes),
              colors.warning
            )}
          </View>
        </View>
      </ScrollView>
    );
  }

  // Project report view
  return (
    <ScrollView style={styles.container}>
      <View style={styles.content}>
        <Text style={styles.pageTitle}>{projectName}</Text>

        {/* Summary Stats */}
        <View style={styles.statsGrid}>
          {renderStatCard("checkbox-outline", "Tasks", projectReport.taskCount)}
          {renderStatCard(
            "checkmark-circle",
            "Completed",
            projectReport.completedTaskCount,
            colors.success
          )}
          {renderStatCard(
            "time",
            "Total Time",
            formatMinutes(projectReport.totalMinutes),
            colors.warning
          )}
        </View>

        {/* View Mode Toggle */}
        <View style={styles.toggleContainer}>
          <TouchableOpacity
            style={[
              styles.toggleButton,
              viewMode === "daily" && styles.toggleButtonActive,
            ]}
            onPress={() => setViewMode("daily")}
          >
            <Text
              style={[
                styles.toggleText,
                viewMode === "daily" && styles.toggleTextActive,
              ]}
            >
              Daily
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.toggleButton,
              viewMode === "weekly" && styles.toggleButtonActive,
            ]}
            onPress={() => setViewMode("weekly")}
          >
            <Text
              style={[
                styles.toggleText,
                viewMode === "weekly" && styles.toggleTextActive,
              ]}
            >
              Weekly
            </Text>
          </TouchableOpacity>
        </View>

        {/* Time Breakdown */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            {viewMode === "daily" ? "Daily Breakdown" : "Weekly Breakdown"}
          </Text>
          {(viewMode === "daily" ? projectReport.dailyTotals : projectReport.weeklyTotals)
            .length === 0 ? (
            <Text style={styles.emptyText}>No time logged yet</Text>
          ) : (
            (viewMode === "daily" ? projectReport.dailyTotals : projectReport.weeklyTotals).map(
              ({ date, minutes }) => renderTimeEntry(date, minutes)
            )
          )}
        </View>

        {/* Task Breakdown */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Time by Task</Text>
          {projectReport.taskTotals.length === 0 ? (
            <Text style={styles.emptyText}>No time logged yet</Text>
          ) : (
            projectReport.taskTotals.map(({ taskId, taskTitle, minutes }) => (
              <View key={taskId} style={styles.taskEntry}>
                <Text style={styles.taskTitle} numberOfLines={1}>
                  {taskTitle}
                </Text>
                <Text style={styles.taskTime}>{formatMinutes(minutes)}</Text>
              </View>
            ))
          )}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.md,
  },
  pageTitle: {
    fontSize: fontSize.xxl,
    fontWeight: "700",
    color: colors.text,
    marginBottom: spacing.lg,
  },
  loadingText: {
    fontSize: fontSize.md,
    color: colors.textSecondary,
    textAlign: "center",
    marginTop: spacing.xl,
  },
  statsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  statCard: {
    flex: 1,
    minWidth: "45%",
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    alignItems: "center",
  },
  statIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm,
  },
  statValue: {
    fontSize: fontSize.xl,
    fontWeight: "700",
    color: colors.text,
  },
  statLabel: {
    fontSize: fontSize.xs,
    color: colors.textSecondary,
    marginTop: spacing.xs,
  },
  toggleContainer: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    padding: spacing.xs,
    marginBottom: spacing.lg,
  },
  toggleButton: {
    flex: 1,
    paddingVertical: spacing.sm,
    alignItems: "center",
    borderRadius: borderRadius.sm,
  },
  toggleButtonActive: {
    backgroundColor: colors.primary,
  },
  toggleText: {
    fontSize: fontSize.sm,
    fontWeight: "500",
    color: colors.textSecondary,
  },
  toggleTextActive: {
    color: colors.surface,
  },
  section: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  sectionTitle: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    color: colors.textSecondary,
    marginBottom: spacing.md,
    textTransform: "uppercase",
  },
  timeEntry: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  timeEntryDate: {
    fontSize: fontSize.sm,
    color: colors.text,
  },
  timeEntryValue: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    color: colors.primary,
  },
  taskEntry: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  taskTitle: {
    flex: 1,
    fontSize: fontSize.sm,
    color: colors.text,
    marginRight: spacing.md,
  },
  taskTime: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    color: colors.primary,
  },
  emptyText: {
    fontSize: fontSize.sm,
    color: colors.textLight,
    textAlign: "center",
    paddingVertical: spacing.md,
  },
});
