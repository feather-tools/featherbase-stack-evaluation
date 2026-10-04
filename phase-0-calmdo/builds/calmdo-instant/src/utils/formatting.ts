import { format, formatDistanceToNow, startOfWeek, endOfWeek, startOfDay, endOfDay } from "date-fns";

// Format minutes into hours and minutes display
export function formatMinutes(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0) {
    return `${minutes}m`;
  }

  if (minutes === 0) {
    return `${hours}h`;
  }

  return `${hours}h ${minutes}m`;
}

// Format date for display
export function formatDate(timestamp: number): string {
  return format(new Date(timestamp), "MMM d, yyyy");
}

// Format date with time
export function formatDateTime(timestamp: number): string {
  return format(new Date(timestamp), "MMM d, yyyy h:mm a");
}

// Format relative time (e.g., "2 hours ago")
export function formatRelativeTime(timestamp: number): string {
  return formatDistanceToNow(new Date(timestamp), { addSuffix: true });
}

// Get start and end of day timestamps
export function getDayRange(date: Date): { start: number; end: number } {
  return {
    start: startOfDay(date).getTime(),
    end: endOfDay(date).getTime(),
  };
}

// Get start and end of week timestamps
export function getWeekRange(date: Date): { start: number; end: number } {
  return {
    start: startOfWeek(date, { weekStartsOn: 1 }).getTime(),
    end: endOfWeek(date, { weekStartsOn: 1 }).getTime(),
  };
}
