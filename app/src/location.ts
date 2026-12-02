// GPS tracking. Foreground updates go over the socket (fast); a background task
// keeps posting over HTTP while the phone is locked or the app is minimised.
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { AppState } from 'react-native';
import { SERVER_URL } from './config';
import { loadSession } from './storage';

export const BACKGROUND_TASK = 'hide-seek-background-location';

// Must be defined at module scope (imported from index.ts) so the OS can wake it.
TaskManager.defineTask(BACKGROUND_TASK, async ({ data, error }) => {
  if (error || !data) return;
  if (AppState.currentState === 'active') return; // the foreground watcher already handles it
  const { locations } = data as { locations: Location.LocationObject[] };
  const latest = locations?.[locations.length - 1];
  if (!latest) return;
  const session = await loadSession();
  if (!session) return;
  try {
    await fetch(`${SERVER_URL}/location`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        code: session.code,
        playerId: session.playerId,
        token: session.token,
        lat: latest.coords.latitude,
        lng: latest.coords.longitude,
        accuracy: latest.coords.accuracy,
      }),
    });
  } catch {
    // offline; try again on the next update
  }
});

export async function requestForegroundPermission(): Promise<boolean> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  return status === 'granted';
}

export async function requestBackgroundPermission(): Promise<boolean> {
  try {
    const { status } = await Location.requestBackgroundPermissionsAsync();
    return status === 'granted';
  } catch {
    return false; // e.g. not supported in Expo Go
  }
}

export async function watchForeground(onLocation: (l: Location.LocationObject) => void) {
  const sub = await Location.watchPositionAsync(
    {
      accuracy: Location.Accuracy.BestForNavigation,
      timeInterval: 2000,
      distanceInterval: 2,
    },
    onLocation,
  );
  return () => sub.remove();
}

export async function startBackgroundTracking(): Promise<boolean> {
  try {
    if (await Location.hasStartedLocationUpdatesAsync(BACKGROUND_TASK)) return true;
    await Location.startLocationUpdatesAsync(BACKGROUND_TASK, {
      accuracy: Location.Accuracy.High,
      timeInterval: 5000,
      distanceInterval: 3,
      pausesUpdatesAutomatically: false,
      activityType: Location.ActivityType.Fitness,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: 'Hide & Seek is running',
        notificationBody: 'Sharing your location with the game.',
        notificationColor: '#ff4d6d',
      },
    });
    return true;
  } catch {
    return false;
  }
}

export async function stopBackgroundTracking() {
  try {
    if (await Location.hasStartedLocationUpdatesAsync(BACKGROUND_TASK)) {
      await Location.stopLocationUpdatesAsync(BACKGROUND_TASK);
    }
  } catch {
    // ignore
  }
}
