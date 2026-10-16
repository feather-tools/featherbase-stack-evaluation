import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { formatMinutes, formatDate } from "../utils/formatting";
import { colors, spacing, borderRadius, fontSize } from "../utils/theme";

interface TimeLogItemProps {
  id: string;
  minutes: number;
  note?: string | null;
  date: number;
  onEdit: () => void;
  onDelete: () => void;
}

export function TimeLogItem({
  minutes,
  note,
  date,
  onEdit,
  onDelete,
}: TimeLogItemProps) {
  return (
    <View style={styles.container}>
      <View style={styles.timeContainer}>
        <Ionicons name="time" size={16} color={colors.primary} />
        <Text style={styles.time}>{formatMinutes(minutes)}</Text>
      </View>

      <View style={styles.content}>
        <Text style={styles.date}>{formatDate(date)}</Text>
        {note && (
          <Text style={styles.note} numberOfLines={2}>
            {note}
          </Text>
        )}
      </View>

      <View style={styles.actions}>
        <TouchableOpacity onPress={onEdit} style={styles.actionButton}>
          <Ionicons name="pencil" size={16} color={colors.textSecondary} />
        </TouchableOpacity>
        <TouchableOpacity onPress={onDelete} style={styles.actionButton}>
          <Ionicons name="trash-outline" size={16} color={colors.danger} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  timeContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.primary + "10",
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: borderRadius.sm,
    marginRight: spacing.md,
  },
  time: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    color: colors.primary,
    marginLeft: spacing.xs,
  },
  content: {
    flex: 1,
  },
  date: {
    fontSize: fontSize.sm,
    color: colors.textSecondary,
  },
  note: {
    fontSize: fontSize.sm,
    color: colors.text,
    marginTop: 2,
  },
  actions: {
    flexDirection: "row",
    gap: spacing.xs,
  },
  actionButton: {
    padding: spacing.xs,
  },
});
