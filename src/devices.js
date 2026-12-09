import { onValue, ref, set, update } from 'firebase/database';
import { realtimeDatabase } from './firebase';

const DEVICES_PATH = 'smarthome/devices';
const SENSORS_PATH = 'smarthome/sensors';
const STATUS_PATH = 'smarthome/status';
const AUTOMATION_CONFIG_PATH = 'smarthome/automation';
const LIGHT_DEVICE_KEYS = [
  'light_living_room',
  'light_bedroom',
  'light_bathroom',
  'light_kitchen',
];
const DEVICE_KEYS = new Set([
  ...LIGHT_DEVICE_KEYS,
  'fan',
  'door',
  'alarm_mode',
]);

/**
 * @param {(devices: Record<string, unknown>) => void} onChange
 * @param {(error: Error) => void} onError
 * @returns {() => void}
 */
export function subscribeToDevices(onChange, onError) {
  return onValue(
    ref(realtimeDatabase, DEVICES_PATH),
    (snapshot) => {
      const devices = { ...(snapshot.val() ?? {}) };
      if (typeof devices.light === 'boolean') {
        LIGHT_DEVICE_KEYS.forEach((key) => {
          if (typeof devices[key] !== 'boolean') {
            devices[key] = devices.light;
          }
        });
      }
      onChange(devices);
    },
    onError,
  );
}

/**
 * @param {(sensors: {
 *   temperature?: number,
 *   humidity?: number,
 *   motion?: boolean,
 *   light_level?: number,
 *   gas_level?: number,
 *   gas_alert?: boolean,
 *   gas_ready?: boolean,
 *   updated_at_ms?: number
 * }) => void} onChange
 * @param {(error: Error) => void} onError
 * @returns {() => void}
 */
export function subscribeToSensors(onChange, onError) {
  return onValue(
    ref(realtimeDatabase, SENSORS_PATH),
    (snapshot) => onChange(snapshot.val() ?? {}),
    onError,
  );
}

/**
 * @param {(status: Record<string, unknown>) => void} onChange
 * @param {(error: Error) => void} onError
 * @returns {() => void}
 */
export function subscribeToStatus(onChange, onError) {
  return onValue(
    ref(realtimeDatabase, STATUS_PATH),
    (snapshot) => onChange(snapshot.val() ?? {}),
    onError,
  );
}

export function subscribeToAutomationConfig(onChange, onError) {
  return onValue(
    ref(realtimeDatabase, AUTOMATION_CONFIG_PATH),
    (snapshot) => onChange(snapshot.val() ?? {}),
    onError,
  );
}

export function saveAutomationConfig(config) {
  return update(ref(realtimeDatabase, AUTOMATION_CONFIG_PATH), config);
}

/**
 * @param {'light_living_room' | 'light_bedroom' | 'light_bathroom' | 'light_kitchen' | 'fan' | 'door' | 'alarm_mode'} deviceKey
 * @param {boolean} enabled
 * @returns {Promise<void>}
 */
export function setDeviceState(deviceKey, enabled) {
  if (!DEVICE_KEYS.has(deviceKey)) {
    throw new Error(`Unknown Firebase device key: ${deviceKey}`);
  }

  return set(ref(realtimeDatabase, `${DEVICES_PATH}/${deviceKey}`), Boolean(enabled));
}
