import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { StatusBadge } from "./StatusBadge";
import { TaskStatus } from "../types";
import { formatMinutes, formatDate } from "../utils/formatting";
import { colors, spacing, borderRadius, fontSize, statusColors } from "../utils/theme";

interface TaskItemProps {
  id: string;
  title: string;
  description?: string | null;
  status: TaskStatus;
  dueDate?: number | null;
  totalMinutes: number;
  onPress: () => void;
  onStatusToggle: () => void;
}

export function TaskItem({
  title,
  description,
  status,
  dueDate,
  totalMinutes,
  onPress,
  onStatusToggle,
}: TaskItemProps) {
  const isDone = status === "done";

  return (
    <TouchableOpacity
      style={styles.container}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <TouchableOpacity
        style={[styles.checkbox, isDone && styles.checkboxDone]}
        onPress={onStatusToggle}
      >
        {isDone && <Ionicons name="checkmark" size={16} color={colors.surface} />}
      </TouchableOpacity>

      <View style={styles.content}>
        <Text style={[styles.title, isDone && styles.titleDone]} numberOfLines={1}>
          {title}
        </Text>
        {description && (
          <Text style={styles.description} numberOfLines={1}>
            {description}
          </Text>
        )}
        <View style={styles.metaRow}>
          <StatusBadge status={status} />
          {totalMinutes > 0 && (
            <View style={styles.timeBadge}>
              <Ionicons name="time-outline" size={12} color={colors.textSecondary} />
              <Text style={styles.timeText}>{formatMinutes(totalMinutes)}</Text>
            </View>
          )}
          {dueDate && (
            <View style={styles.dueBadge}>
              <Ionicons name="calendar-outline" size={12} color={colors.textSecondary} />
              <Text style={styles.dueText}>{formatDate(dueDate)}</Text>
            </View>
          )}
        </View>
      </View>

      <Ionicons name="chevron-forward" size={20} color={colors.textLight} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: borderRadius.lg,
    marginBottom: spacing.sm,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: borderRadius.sm,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    marginRight: spacing.md,
  },
  checkboxDone: {
    backgroundColor: colors.success,
    borderColor: colors.success,
  },
  content: {
    flex: 1,
  },
  title: {
    fontSize: fontSize.md,
    fontWeight: "500",
    color: colors.text,
  },
  titleDone: {
    textDecorationLine: "line-through",
    color: colors.textSecondary,
  },
  description: {
    fontSize: fontSize.sm,
    color: colors.textSecondary,
    marginTop: 2,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: spacing.xs,
    flexWrap: "wrap",
    gap: spacing.xs,
  },
  timeBadge: {
    flexDirection: "row",
    alignItems: "center",
  },
  timeText: {
    fontSize: fontSize.xs,
    color: colors.textSecondary,
    marginLeft: 4,
  },
  dueBadge: {
    flexDirection: "row",
    alignItems: "center",
  },
  dueText: {
    fontSize: fontSize.xs,
    color: colors.textSecondary,
    marginLeft: 4,
  },
});
