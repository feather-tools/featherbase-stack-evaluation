import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  Alert,
} from 'react-native';
import { db } from '../db';
import { Task, TimeLog } from '../types';
import { updateTask, updateTaskStatus } from '../utils/tasks';
import { createTimeLog, updateTimeLog, deleteTimeLog } from '../utils/timeLogs';
import {
  getTotalMinutesForTask,
  getTimeLogsByTask,
} from '../utils/reports';

interface TaskDetailProps {
  taskId: string | null;
  onClose: () => void;
}

export const TaskDetail: React.FC<TaskDetailProps> = ({ taskId, onClose }) => {
  const { data, isLoading } = db.useQuery(
    taskId
      ? {
          tasks: {
            $: { where: { id: taskId } },
          },
          time_logs: {
            $: { where: { task_id: taskId } },
          },
        }
      : { tasks: {}, time_logs: {} }
  );

  const [showTimeLogModal, setShowTimeLogModal] = useState(false);
  const [editingTimeLog, setEditingTimeLog] = useState<TimeLog | null>(null);
  const [timeLogMinutes, setTimeLogMinutes] = useState('');
  const [timeLogNote, setTimeLogNote] = useState('');

  const task = taskId ? (data.tasks || [])[0] : null;
  const timeLogs = taskId ? (data.time_logs || []) : [];
  const taskTimeLogs = taskId ? getTimeLogsByTask(taskId, timeLogs as TimeLog[]) : [];
  const totalMinutes = taskId ? getTotalMinutesForTask(taskId, timeLogs as TimeLog[]) : 0;

  const handleToggleStatus = async () => {
    if (!task) return;

    const newStatus =
      task.status === 'todo'
        ? 'in_progress'
        : task.status === 'in_progress'
        ? 'done'
        : 'todo';

    try {
      await updateTaskStatus(task.id, newStatus);
    } catch (error: any) {
      Alert.alert('Error', error.message || 'Failed to update task status');
    }
  };

  const handleSaveTimeLog = async () => {
    if (!taskId) return;

    const minutes = parseInt(timeLogMinutes, 10);
    if (isNaN(minutes) || minutes <= 0) {
      Alert.alert('Error', 'Minutes must be a positive integer');
      return;
    }

    try {
      if (editingTimeLog) {
        await updateTimeLog(editingTimeLog.id, {
          minutes,
          note: timeLogNote,
        });
      } else {
        await createTimeLog(taskId, minutes, timeLogNote);
      }
      setTimeLogMinutes('');
      setTimeLogNote('');
      setEditingTimeLog(null);
      setShowTimeLogModal(false);
    } catch (error: any) {
      Alert.alert('Error', error.message || 'Failed to save time log');
    }
  };

  const handleEditTimeLog = (timeLog: TimeLog) => {
    setEditingTimeLog(timeLog);
    setTimeLogMinutes(timeLog.minutes?.toString() || '');
    setTimeLogNote(timeLog.note || '');
    setShowTimeLogModal(true);
  };

  const handleDeleteTimeLog = (timeLogId: string) => {
    Alert.alert('Delete Time Log', 'Are you sure?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteTimeLog(timeLogId);
          } catch (error: any) {
            Alert.alert('Error', error.message || 'Failed to delete time log');
          }
        },
      },
    ]);
  };

  if (!taskId) {
    return null;
  }

  if (isLoading) {
    return (
      <View style={styles.container}>
        <Text>Loading...</Text>
      </View>
    );
  }

  if (!task) {
    return (
      <View style={styles.container}>
        <Text>Task not found</Text>
      </View>
    );
  }

  const statusColors = {
    todo: '#999',
    in_progress: '#FF9800',
    done: '#4CAF50',
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerText}>Task Details</Text>
        <TouchableOpacity onPress={onClose}>
          <Text style={styles.closeButton}>✕</Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.content}>
        <View style={styles.section}>
          <View style={styles.statusRow}>
            <TouchableOpacity
              style={[
                styles.statusButton,
                { backgroundColor: statusColors[task.status] },
              ]}
              onPress={handleToggleStatus}
            >
              <Text style={styles.statusText}>
                {task.status === 'done'
                  ? '✓ Done'
                  : task.status === 'in_progress'
                  ? '◐ In Progress'
                  : '○ To Do'}
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.title}>{task.title}</Text>
          {task.description && (
            <Text style={styles.description}>{task.description}</Text>
          )}
        </View>

        <View style={styles.section}>
          <View style={styles.reportHeader}>
            <Text style={styles.sectionTitle}>Time Tracking</Text>
            <Text style={styles.totalTime}>
              Total: {Math.floor(totalMinutes / 60)}h {totalMinutes % 60}m
            </Text>
          </View>

          <TouchableOpacity
            style={styles.addTimeLogButton}
            onPress={() => {
              setEditingTimeLog(null);
              setTimeLogMinutes('');
              setTimeLogNote('');
              setShowTimeLogModal(true);
            }}
          >
            <Text style={styles.addTimeLogButtonText}>+ Log Time</Text>
          </TouchableOpacity>

          {taskTimeLogs.length === 0 ? (
            <Text style={styles.emptyText}>No time logs yet</Text>
          ) : (
            taskTimeLogs.map((log: TimeLog) => (
              <View key={log.id} style={styles.timeLogItem}>
                <View style={styles.timeLogContent}>
                  <Text style={styles.timeLogMinutes}>
                    {log.minutes} {log.minutes === 1 ? 'minute' : 'minutes'}
                  </Text>
                  {log.note && <Text style={styles.timeLogNote}>{log.note}</Text>}
                  {log.date && (
                    <Text style={styles.timeLogDate}>
                      {new Date(typeof log.date === 'number' ? log.date : new Date(log.date).getTime()).toLocaleDateString()}
                    </Text>
                  )}
                </View>
                <View style={styles.timeLogActions}>
                  <TouchableOpacity
                    onPress={() => handleEditTimeLog(log)}
                    style={styles.editButton}
                  >
                    <Text style={styles.editButtonText}>Edit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleDeleteTimeLog(log.id)}
                    style={styles.deleteButton}
                  >
                    <Text style={styles.deleteButtonText}>Delete</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      <Modal
        visible={showTimeLogModal}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setShowTimeLogModal(false);
          setEditingTimeLog(null);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>
              {editingTimeLog ? 'Edit Time Log' : 'Log Time'}
            </Text>
            <TextInput
              style={styles.input}
              placeholder="Minutes"
              value={timeLogMinutes}
              onChangeText={setTimeLogMinutes}
              keyboardType="numeric"
            />
            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder="Note (optional)"
              value={timeLogNote}
              onChangeText={setTimeLogNote}
              multiline
              numberOfLines={3}
            />
            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.button, styles.cancelButton]}
                onPress={() => {
                  setShowTimeLogModal(false);
                  setEditingTimeLog(null);
                }}
              >
                <Text style={styles.buttonText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.button, styles.createButton]}
                onPress={handleSaveTimeLog}
              >
                <Text style={styles.buttonText}>
                  {editingTimeLog ? 'Update' : 'Save'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: 350,
    backgroundColor: 'white',
    borderLeftWidth: 1,
    borderLeftColor: '#ddd',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#ddd',
  },
  headerText: {
    fontSize: 20,
    fontWeight: 'bold',
  },
  closeButton: {
    fontSize: 24,
    color: '#666',
  },
  content: {
    flex: 1,
  },
  section: {
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  statusRow: {
    marginBottom: 16,
  },
  statusButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    alignSelf: 'flex-start',
  },
  statusText: {
    color: 'white',
    fontWeight: '600',
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  description: {
    fontSize: 16,
    color: '#666',
    lineHeight: 24,
  },
  reportHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  totalTime: {
    fontSize: 16,
    fontWeight: '600',
    color: '#007AFF',
  },
  addTimeLogButton: {
    backgroundColor: '#007AFF',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginBottom: 16,
  },
  addTimeLogButtonText: {
    color: 'white',
    fontWeight: '600',
  },
  timeLogItem: {
    padding: 12,
    borderWidth: 1,
    borderColor: '#eee',
    borderRadius: 8,
    marginBottom: 8,
  },
  timeLogContent: {
    marginBottom: 8,
  },
  timeLogMinutes: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  timeLogNote: {
    fontSize: 14,
    color: '#666',
    marginBottom: 4,
  },
  timeLogDate: {
    fontSize: 12,
    color: '#999',
  },
  timeLogActions: {
    flexDirection: 'row',
    gap: 8,
  },
  editButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#f0f0f0',
    borderRadius: 6,
  },
  editButtonText: {
    fontSize: 14,
    color: '#007AFF',
  },
  deleteButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#ffebee',
    borderRadius: 6,
  },
  deleteButtonText: {
    fontSize: 14,
    color: '#f44336',
  },
  emptyText: {
    fontSize: 14,
    color: '#999',
    textAlign: 'center',
    padding: 16,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 24,
    width: '80%',
    maxWidth: 400,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 16,
  },
  input: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
    fontSize: 16,
  },
  textArea: {
    height: 80,
    textAlignVertical: 'top',
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
  },
  button: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  cancelButton: {
    backgroundColor: '#f0f0f0',
  },
  createButton: {
    backgroundColor: '#007AFF',
  },
  buttonText: {
    color: 'white',
    fontWeight: '600',
  },
});

