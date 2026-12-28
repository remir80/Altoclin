declare module 'expo' {
  export function registerRootComponent(component: unknown): void;
}
declare module 'expo/config' {
  export interface ExpoConfig {
    [key: string]: unknown;
  }
  export interface ConfigContext {
    config: Record<string, unknown>;
  }
}
declare module 'expo-secure-store' {
  export const WHEN_UNLOCKED_THIS_DEVICE_ONLY: number;
  export function getItemAsync(key: string): Promise<string | null>;
  export function setItemAsync(key: string, value: string, options?: Record<string, unknown>): Promise<void>;
  export function deleteItemAsync(key: string): Promise<void>;
}
declare module 'expo-local-authentication' {
  export function hasHardwareAsync(): Promise<boolean>;
  export function isEnrolledAsync(): Promise<boolean>;
  export function authenticateAsync(options?: Record<string, unknown>): Promise<{ success: boolean }>;
}
declare module 'expo-notifications' {
  export function setNotificationHandler(handler: unknown): void;
  export function getPermissionsAsync(): Promise<{ status: string }>;
  export function requestPermissionsAsync(): Promise<{ status: string }>;
  export function getExpoPushTokenAsync(options?: Record<string, unknown>): Promise<{ data: string }>;
}
declare module 'expo-device' {
  export const isDevice: boolean;
  export const modelName: string | null;
  export const osVersion: string | null;
}
declare module 'expo-constants' {
  const Constants: {
    expoConfig?: { version?: string; extra?: { apiBaseUrl?: string; eas?: { projectId?: string } } };
  };
  export default Constants;
}
declare module 'expo-av' {
  export const Audio: {
    requestPermissionsAsync: () => Promise<{ granted: boolean }>;
    setAudioModeAsync: (opts: Record<string, unknown>) => Promise<void>;
    Recording: {
      createAsync: (opts: unknown) => Promise<{
        recording: {
          pauseAsync: () => Promise<void>;
          startAsync: () => Promise<void>;
          stopAndUnloadAsync: () => Promise<void>;
          getURI: () => string | null;
          getStatusAsync: () => Promise<{ durationMillis?: number }>;
        };
      }>;
    };
    RecordingOptionsPresets: { HIGH_QUALITY: unknown };
  };
}
declare module 'expo-status-bar' {
  import type React from 'react';
  export const StatusBar: React.ComponentType<{ style?: 'light' | 'dark' | 'auto' }>;
}
declare module '@expo/vector-icons' {
  import type React from 'react';
  export const Ionicons: React.ComponentType<{ name: string; size?: number; color?: string }>;
}
declare module 'react-native-safe-area-context' {
  import type React from 'react';
  export const SafeAreaProvider: React.ComponentType<{ children: React.ReactNode }>;
  export const SafeAreaView: React.ComponentType<{ children: React.ReactNode; style?: unknown; edges?: string[] }>;
}
declare module 'react-native' {
  import type React from 'react';
  export const Platform: { OS: 'ios' | 'android' | 'web'; select: <T>(obj: Record<string, T>) => T };
  export const AppState: {
    addEventListener: (event: string, cb: (state: string) => void) => { remove: () => void };
  };
  export const View: React.ComponentType<any>;
  export const Text: React.ComponentType<any>;
  export const ScrollView: React.ComponentType<any>;
  export const TouchableOpacity: React.ComponentType<any>;
  export const Pressable: React.ComponentType<any>;
  export const TextInput: React.ComponentType<any>;
  export const Switch: React.ComponentType<any>;
  export const Modal: React.ComponentType<any>;
  export const RefreshControl: React.ComponentType<any>;
  export const ActivityIndicator: React.ComponentType<any>;
  export const KeyboardAvoidingView: React.ComponentType<any>;
  export const Image: React.ComponentType<any>;
  export const StyleSheet: { create: <T extends Record<string, unknown>>(styles: T) => T };
}
