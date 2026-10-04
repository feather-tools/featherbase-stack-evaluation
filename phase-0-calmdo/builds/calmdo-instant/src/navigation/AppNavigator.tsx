import React from "react";
import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import {
  ProjectListScreen,
  TaskListScreen,
  TaskDetailScreen,
  ReportsScreen,
} from "../screens";
import { RootStackParamList } from "./types";
import { colors } from "../utils/theme";

const Stack = createNativeStackNavigator<RootStackParamList>();

export function AppNavigator() {
  return (
    <NavigationContainer>
      <Stack.Navigator
        screenOptions={{
          headerStyle: {
            backgroundColor: colors.surface,
          },
          headerTintColor: colors.text,
          headerShadowVisible: false,
          contentStyle: {
            backgroundColor: colors.background,
          },
        }}
      >
        <Stack.Screen
          name="Projects"
          component={ProjectListScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="Tasks"
          component={TaskListScreen}
          options={({ route }) => ({
            title: route.params.projectName,
          })}
        />
        <Stack.Screen
          name="TaskDetail"
          component={TaskDetailScreen}
          options={({ route }) => ({
            title: route.params.taskTitle,
          })}
        />
        <Stack.Screen
          name="Reports"
          component={ReportsScreen}
          options={({ route }) => ({
            title: route.params?.projectName ? "Project Report" : "Reports",
          })}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
