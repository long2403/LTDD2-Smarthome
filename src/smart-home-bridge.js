import { useSyncExternalStore } from 'react';

let snapshot = {
  authReady: false,
  accounts: [],
  activities: [],
  automations: [],
  connected: false,
  currentUser: null,
  devices: [],
  deviceStatus: {},
  firebaseError: '',
  automationConfig: {
    gas_on_threshold: 2000,
    auto_fan_enabled: true,
    fan_temp_on: 32,
    fan_hum_on: 40,
    auto_light_enabled: true,
    light_threshold: 2000,
    light_bright_above_threshold: false,
  },
  gasThreshold: '2000',
  rooms: [],
  states: {},
  sensor: {},
  actions: {},
};

const listeners = new Set();

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot() {
  return snapshot;
}

export function updateSmartHomeBridge(nextSnapshot) {
  snapshot = { ...snapshot, ...nextSnapshot };
  listeners.forEach((listener) => listener());
}

export function useSmartHomeBridge() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
