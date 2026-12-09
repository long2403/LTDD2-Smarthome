import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import {
  createUserWithEmailAndPassword,
  getIdToken,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { get, onValue, ref, set, update } from 'firebase/database';
import { router, useLocalSearchParams } from 'expo-router';
import { auth, realtimeDatabase } from './src/firebase';
import { updateSmartHomeBridge } from './src/smart-home-bridge';
import {
  saveAutomationConfig,
  setDeviceState,
  subscribeToAutomationConfig,
  subscribeToDevices,
  subscribeToSensors,
  subscribeToStatus,
} from './src/devices';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

const LIGHT_KEYS = [
  'light_living_room',
  'light_bedroom',
  'light_bathroom',
  'light_kitchen',
];

const DEVICES = [
  { key: 'door', label: 'Cửa chính', room: 'Sảnh', icon: '🚪', canConfirm: true },
  { key: 'light_living_room', label: 'Đèn phòng khách', room: 'Phòng khách', icon: '💡' },
  { key: 'light_bedroom', label: 'Đèn phòng ngủ', room: 'Phòng ngủ', icon: '💡' },
  { key: 'light_bathroom', label: 'Đèn nhà vệ sinh', room: 'Nhà vệ sinh', icon: '💡' },
  { key: 'light_kitchen', label: 'Đèn bếp', room: 'Bếp', icon: '💡' },
  { key: 'fan', label: 'Quạt', room: 'Bếp', icon: '🌀' },
  { key: 'alarm_mode', label: 'Chế độ báo động', room: 'Hệ thống', icon: '📢' },
];

const ROOMS = [
  { name: 'Sảnh', icon: '🚪' },
  { name: 'Phòng khách', icon: '🛋️' },
  { name: 'Phòng ngủ', icon: '🛏️' },
  { name: 'Nhà vệ sinh', icon: '🚿' },
  { name: 'Bếp', icon: '🍳' },
  { name: 'Hệ thống', icon: '📢' },
];

const TABS = [
  { key: 'home', label: 'Trang chủ', icon: 'home' },
  { key: 'rooms', label: 'Phòng', icon: 'grid' },
  { key: 'automation', label: 'Tự động', icon: 'flash' },
  { key: 'activity', label: 'Hoạt động', icon: 'time' },
  { key: 'settings', label: 'Cài đặt', icon: 'settings' },
];

/** @type {{ temp: number | null, hum: number | null, gas: number, light: number, motion: number, gas_alarm: number }} */
const initialSensor = {
  temp: null,
  hum: null,
  gas: 0,
  light: 0,
  motion: 0,
  gas_alarm: 0,
};

const DEFAULT_AUTOMATION_CONFIG = {
  gas_on_threshold: 2000,
  auto_fan_enabled: true,
  fan_temp_on: 32,
  fan_hum_on: 40,
  auto_light_enabled: true,
  light_threshold: 2000,
  light_bright_above_threshold: false,
};

function normalizeAutomationConfig(value) {
  const config = { ...DEFAULT_AUTOMATION_CONFIG, ...value };
  const numericRanges = {
    gas_on_threshold: [100, 4095],
    fan_temp_on: [10, 50],
    fan_hum_on: [10, 90],
    light_threshold: [0, 4095],
  };

  Object.entries(numericRanges).forEach(([key, [min, max]]) => {
    const number = Number(config[key]);
    config[key] = Number.isFinite(number) && number >= min && number <= max
      ? number
      : DEFAULT_AUTOMATION_CONFIG[key];
  });

  ['auto_fan_enabled', 'auto_light_enabled', 'light_bright_above_threshold'].forEach((key) => {
    config[key] = config[key] === true;
  });

  return config;
}

function isDatabasePermissionDenied(error) {
  return error?.code === 'PERMISSION_DENIED'
    || (typeof error?.message === 'string'
      && error.message.toLowerCase().includes('permission denied'));
}

async function claimInitialAdmin(user) {
  if (!user.emailVerified || !user.email) return false;
  const email = user.email.trim().toLowerCase();
  const configuredEmail = (await get(ref(realtimeDatabase, 'system/initialAdminEmail')))
    .val();
  if (typeof configuredEmail !== 'string' || configuredEmail.trim().toLowerCase() !== email) {
    return false;
  }

  const adminUidRef = ref(realtimeDatabase, 'system/adminUid');
  const adminUidSnapshot = await get(adminUidRef);
  if (adminUidSnapshot.exists() && adminUidSnapshot.val() !== user.uid) {
    return false;
  }
  if (!adminUidSnapshot.exists()) {
    try {
      await set(adminUidRef, user.uid);
    } catch (error) {
      const currentAdmin = await get(adminUidRef);
      if (currentAdmin.val() !== user.uid) throw error;
    }
  }

  const memberRef = ref(realtimeDatabase, `members/${user.uid}`);
  const currentMember = (await get(memberRef)).val();
  if (currentMember?.role !== 'admin' || currentMember?.status !== 'approved') {
    await set(memberRef, {
      name: user.displayName || email.split('@')[0],
      email,
      role: 'admin',
      status: 'approved',
      createdAt: currentMember?.createdAt || Date.now(),
    });
  }
  return true;
}

export default function App() {
  const routeParams = useLocalSearchParams();
  const [authLoading, setAuthLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authMode, setAuthMode] = useState('login');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [activeTab, setActiveTab] = useState('home');
  const [connected, setConnected] = useState(false);
  const [states, setStates] = useState({});
  const [deviceStatus, setDeviceStatus] = useState({});
  const [automationConfig, setAutomationConfig] = useState(DEFAULT_AUTOMATION_CONFIG);
  const [sensor, setSensor] = useState(initialSensor);
  const [activities, setActivities] = useState([
    { id: 1, icon: '🏠', title: 'Ứng dụng đã khởi động', time: 'Vừa xong', type: 'system' },
  ]);
  const activityIdRef = useRef(2);
  const [automations, setAutomations] = useState([
    { id: 1, title: 'Bật đèn khi có người', detail: 'Khi chuyển động được phát hiện', enabled: true, icon: '👤' },
    { id: 2, title: 'Cảnh báo khí gas', detail: 'Thông báo ngay khi khí gas báo động', enabled: true, icon: '⚠️' },
    { id: 3, title: 'Chế độ ban đêm', detail: 'Tắt đèn và bật chế độ an ninh lúc 22:00', enabled: false, icon: '🌙' },
  ]);
  const [notifications, setNotifications] = useState(true);
  const [darkMode, setDarkMode] = useState(false);
  const [firebaseError, setFirebaseError] = useState('');
  const [retryCount, setRetryCount] = useState(0);
  const [accounts, setAccounts] = useState([]);
  const notificationsRef = useRef(true);
  const motionRef = useRef(0);
  const gasAlarmRef = useRef(0);
  const lastMotionNotificationRef = useRef(0);

  const scheduleLocalNotification = useCallback(async (title, body) => {
    if (!notificationsRef.current) return;

    try {
      await Notifications.scheduleNotificationAsync({
        content: {
          title,
          body,
          sound: 'default',
        },
        trigger: null,
      });
    } catch (error) {
      console.log('Không thể hiển thị thông báo local:', error);
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    const prepareNotifications = async () => {
      let permission;
      try {
        permission = await Notifications.requestPermissionsAsync();
      } catch (error) {
        console.log('Không thể yêu cầu quyền thông báo:', error);
        return;
      }
      if (!mounted || permission.status !== 'granted') return;
    };

    prepareNotifications();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    notificationsRef.current = notifications;
  }, [notifications]);

  useEffect(() => {
    let mounted = true;
    let authGeneration = 0;
    let unsubscribeMember = null;
    let unsubscribeMembers = null;

    const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
      const generation = ++authGeneration;
      const isCurrentSession = () => mounted && generation === authGeneration;
      if (unsubscribeMember) unsubscribeMember();
      if (unsubscribeMembers) unsubscribeMembers();
      unsubscribeMember = null;
      unsubscribeMembers = null;
      setAccounts([]);

      if (!user) {
        setCurrentUser(null);
        setIsAuthenticated(false);
        setAuthLoading(false);
        return;
      }

      setAuthLoading(true);
      try {
        await reload(user);
        if (!isCurrentSession()) return;
        const freshUser = auth.currentUser || user;
        if (!freshUser.emailVerified) {
          if (isCurrentSession()) {
            setCurrentUser(null);
            setIsAuthenticated(false);
            setAuthLoading(false);
          }
          return;
        }

        await getIdToken(freshUser, true);
        await claimInitialAdmin(freshUser);
        if (!isCurrentSession()) return;

        unsubscribeMember = onValue(
          ref(realtimeDatabase, `members/${freshUser.uid}`),
          (snapshot) => {
            if (!isCurrentSession()) return;
            const member = snapshot.val();
            if (
              member?.status === 'approved'
              && ['admin', 'member'].includes(member.role)
              && freshUser.emailVerified
            ) {
              const nextUser = {
                uid: freshUser.uid,
                name: member.name || freshUser.displayName || freshUser.email,
                email: freshUser.email,
                role: member.role,
                status: member.status,
              };
              setCurrentUser(nextUser);
              setIsAuthenticated(true);
              setAuthLoading(false);
              if (member.role === 'admin') {
                unsubscribeMembers = onValue(
                  ref(realtimeDatabase, 'members'),
                  (membersSnapshot) => {
                    if (!isCurrentSession()) return;
                    const records = membersSnapshot.val() || {};
                    setAccounts(Object.entries(records).map(([uid, account]) => ({
                      uid,
                      ...account,
                    })));
                  },
                  (error) => {
                    if (!isCurrentSession()) return;
                    console.error('Không thể tải danh sách thành viên Firebase:', error);
                    setFirebaseError('Không thể tải danh sách thành viên.');
                  },
                );
              }
              return;
            }

            setCurrentUser(null);
            setIsAuthenticated(false);
            setAuthLoading(false);
            if (member?.status === 'pending' || member?.status === 'rejected') {
              signOut(auth).catch((error) => {
                console.error('Không thể đăng xuất tài khoản chưa được duyệt:', error);
              });
            }
          },
          (error) => {
            if (!isCurrentSession()) return;
            console.error('Không thể đọc quyền truy cập Firebase:', error);
            setFirebaseError('Không thể xác minh quyền truy cập.');
            setCurrentUser(null);
            setIsAuthenticated(false);
            setAuthLoading(false);
          },
        );
      } catch (error) {
        if (!isCurrentSession()) return;
        if (isDatabasePermissionDenied(error)) {
          console.warn('Firebase Realtime Database denied the account setup read.');
          setFirebaseError('Realtime Database từ chối truy cập. Hãy publish database.rules.json và kiểm tra system/initialAdminEmail.');
        } else {
          console.error('Không thể khôi phục phiên Firebase:', error);
          setFirebaseError('Không thể xác minh tài khoản với Firebase.');
        }
        setCurrentUser(null);
        setIsAuthenticated(false);
        setAuthLoading(false);
      }
    });

    return () => {
      mounted = false;
      unsubscribeAuth();
      if (unsubscribeMember) unsubscribeMember();
      if (unsubscribeMembers) unsubscribeMembers();
    };
  }, []);

  const addActivity = useCallback((icon, title, type = 'device') => {
    setActivities((prev) => [{
      id: activityIdRef.current++,
      icon,
      title,
      time: 'Vừa xong',
      type,
    }, ...prev].slice(0, 30));
  }, []);

  const submitAuth = async () => {
    const email = authEmail.trim().toLowerCase();
    const password = authPassword;

    if (!email.includes('@') || !email.includes('.')) {
      Alert.alert('Email không hợp lệ', 'Vui lòng nhập đúng địa chỉ email.');
      return;
    }

    if (authMode === 'register' && password.length < 6) {
      Alert.alert('Mật khẩu chưa đủ mạnh', 'Mật khẩu cần ít nhất 6 ký tự.');
      return;
    }

    try {
      if (authMode === 'register') {
        const name = authName.trim();
        if (!name) {
          Alert.alert('Thiếu họ tên', 'Vui lòng nhập họ tên của bạn.');
          return;
        }

        const credential = await createUserWithEmailAndPassword(auth, email, password);
        await updateProfile(credential.user, { displayName: name });
        await set(ref(realtimeDatabase, `members/${credential.user.uid}`), {
          name,
          email,
          role: 'member',
          status: 'pending',
          createdAt: Date.now(),
        });
        await sendEmailVerification(credential.user);
        await signOut(auth);
        setAuthPassword('');
        setAuthMode('login');
        Alert.alert(
          'Kiểm tra email',
          'Tài khoản đã tạo ở trạng thái chờ. Hãy xác minh email, sau đó admin sẽ cấp quyền truy cập.',
        );
        return;
      }

      const credential = await signInWithEmailAndPassword(auth, email, password);
      await reload(credential.user);
      const signedInUser = auth.currentUser || credential.user;
      if (!signedInUser.emailVerified) {
        await sendEmailVerification(signedInUser);
        await signOut(auth);
        Alert.alert('Cần xác minh email', 'Đã gửi lại liên kết xác minh. Hãy xác minh email rồi đăng nhập lại.');
        return;
      }

      await getIdToken(signedInUser, true);
      await claimInitialAdmin(signedInUser);
      const memberRef = ref(realtimeDatabase, `members/${signedInUser.uid}`);
      let memberSnapshot = await get(memberRef);
      if (!memberSnapshot.exists()) {
        await set(memberRef, {
          name: signedInUser.displayName || email.split('@')[0],
          email,
          role: 'member',
          status: 'pending',
          createdAt: Date.now(),
        });
        memberSnapshot = await get(memberRef);
      }
      const member = memberSnapshot.val();
      if (member?.status !== 'approved') {
        await signOut(auth);
        Alert.alert(
          member?.status === 'rejected' ? 'Truy cập bị từ chối' : 'Đang chờ cấp quyền',
          member?.status === 'rejected'
            ? 'Admin đã từ chối yêu cầu truy cập tài khoản này.'
            : 'Email đã xác minh. Hãy chờ admin cấp quyền truy cập nhà thông minh.',
        );
        return;
      }

      setCurrentUser({
        uid: signedInUser.uid,
        name: member.name || signedInUser.displayName || email,
        email,
        role: member.role,
        status: member.status,
      });
      setIsAuthenticated(true);
      setAuthPassword('');
    } catch (error) {
      const code = error?.code;
      const credentialError = [
        'auth/invalid-credential',
        'auth/user-not-found',
        'auth/wrong-password',
      ].includes(code);
      const databasePermissionDenied = isDatabasePermissionDenied(error);
      if (credentialError) {
        console.warn('Firebase rejected the sign-in credentials:', code);
      } else if (databasePermissionDenied) {
        console.warn('Firebase Realtime Database denied the account setup read.');
      } else {
        console.error('Lỗi xác thực Firebase:', error);
      }

      const message = code === 'auth/email-already-in-use'
        ? 'Email này đã có tài khoản. Hãy đăng nhập thay vì đăng ký.'
        : credentialError
          ? 'Firebase không tìm thấy tài khoản này hoặc mật khẩu không đúng. Tài khoản cũ chỉ lưu trên điện thoại chưa được chuyển sang Firebase. Nếu chưa có tài khoản trong Firebase Authentication, hãy bật Email/Password rồi chọn “Đăng ký ngay”.'
          : code === 'auth/operation-not-allowed'
            ? 'Firebase chưa bật phương thức đăng nhập Email/Password.'
            : databasePermissionDenied
            ? 'Realtime Database từ chối quyền đọc. Hãy publish database.rules.json trong Realtime Database → Rules và đặt system/initialAdminEmail đúng email admin.'
            : code === 'auth/weak-password'
            ? 'Mật khẩu cần ít nhất 6 ký tự.'
              : 'Không thể xác thực hoặc lưu yêu cầu với Firebase.';
      Alert.alert('Không thể xử lý', message);
    }
  };

  const logout = async () => {
    Alert.alert('Đăng xuất', 'Bạn có chắc muốn đăng xuất khỏi ứng dụng?', [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Đăng xuất',
        style: 'destructive',
        onPress: async () => {
          await signOut(auth);
          setAuthPassword('');
          setAuthMode('login');
        },
      },
    ]);
  };

  useEffect(() => {
    if (!currentUser || currentUser.status !== 'approved') {
      setConnected(false);
      setStates({});
      setDeviceStatus({});
      setSensor(initialSensor);
      setFirebaseError('');
      return undefined;
    }

    const listenerState = { devices: false, sensors: false, status: false };
    let active = true;
    let wasConnected = false;
    setConnected(false);
    setFirebaseError('');

    const updateListenerState = (name, error) => {
      if (!active) return;
      listenerState[name] = !error;
      const allConnected = Object.values(listenerState).every(Boolean);
      setConnected(allConnected);

      if (error) {
        setFirebaseError(error.message || 'Không thể đọc dữ liệu Firebase.');
        wasConnected = false;
        console.error(`Firebase ${name} listener error:`, error);
      } else if (allConnected) {
        setFirebaseError('');
        if (!wasConnected) {
          wasConnected = true;
          addActivity('📡', 'Đã kết nối Firebase Realtime Database', 'system');
        }
      }
    };

    const handleListenerError = (name) => (error) => {
      updateListenerState(name, error);
    };

    const unsubscribeDevices = subscribeToDevices((deviceStates) => {
      updateListenerState('devices');
      const knownStates = DEVICES.reduce((result, device) => {
        if (typeof deviceStates[device.key] === 'boolean') {
          result[device.key] = deviceStates[device.key];
        }
        return result;
      }, {});
      setStates((previous) => ({ ...previous, ...knownStates }));
    }, handleListenerError('devices'));

    const unsubscribeStatus = subscribeToStatus((status) => {
      updateListenerState('status');
      setDeviceStatus(status);
    }, handleListenerError('status'));

    const unsubscribeSensors = subscribeToSensors((sensorData) => {
      updateListenerState('sensors');

      const temperatureValue = sensorData.temperature == null
        ? null
        : Number(sensorData.temperature);
      const humidityValue = sensorData.humidity == null
        ? null
        : Number(sensorData.humidity);
      const gasReading = Number(sensorData.gas_level);
      const gasValue = Number.isFinite(gasReading) ? gasReading : 0;
      const motionDetected = Boolean(sensorData.motion);
      const gasThreshold = automationConfig.gas_on_threshold;
      const gasThresholdAlert = sensorData.gas_ready === true
        && Number.isFinite(gasReading)
        && gasReading >= gasThreshold;
      const gasAlertDetected = Boolean(sensorData.gas_alert) || gasThresholdAlert;

      setSensor((previous) => ({
        ...previous,
        temp: Number.isFinite(temperatureValue) ? temperatureValue : null,
        hum: Number.isFinite(humidityValue) ? humidityValue : null,
        gas: Number.isFinite(gasValue) ? gasValue : 0,
        light: sensorData.light_level ?? 0,
        motion: motionDetected ? 1 : 0,
        gas_alarm: gasAlertDetected ? 1 : 0,
      }));

      if (motionDetected && !motionRef.current) {
        motionRef.current = 1;
        const now = Date.now();
        if (now - lastMotionNotificationRef.current >= 30_000) {
          lastMotionNotificationRef.current = now;
          addActivity('🚨', 'Phát hiện chuyển động', 'alert');
          scheduleLocalNotification(
            'Cảnh báo chuyển động',
            'Cảm biến vừa phát hiện có người trong nhà.',
          );
        }
      } else if (!motionDetected) {
        motionRef.current = 0;
      }

      if (gasAlertDetected && !gasAlarmRef.current) {
        gasAlarmRef.current = 1;
        addActivity('⚠️', `Cảnh báo khí gas (${gasValue} ADC)`, 'alert');
        scheduleLocalNotification(
          'Cảnh báo khí gas',
          `Cảm biến báo ${gasValue} ADC (ngưỡng ${gasThreshold}). Hãy kiểm tra khu vực ngay.`,
        );
      } else if (!gasAlertDetected) {
        gasAlarmRef.current = 0;
      }
    }, handleListenerError('sensors'));

    const unsubscribeAutomationConfig = subscribeToAutomationConfig((config) => {
      if (active) setAutomationConfig(normalizeAutomationConfig(config));
    }, (error) => {
      if (active) console.error('Firebase automation configuration listener error:', error);
    });

    return () => {
      active = false;
      unsubscribeDevices();
      unsubscribeStatus();
      unsubscribeSensors();
      unsubscribeAutomationConfig();
    };
  }, [
    retryCount,
    currentUser,
    addActivity,
    scheduleLocalNotification,
    automationConfig.gas_on_threshold,
  ]);

  const toggleDevice = (device, value) => {
    if (!connected) {
      Alert.alert('Chưa kết nối', 'Kết nối Firebase trước khi điều khiển thiết bị.');
      return;
    }

    if (device.canConfirm && value) {
      Alert.alert(
        `Điều khiển ${device.label}`,
        `Bạn có chắc muốn bật ${device.label.toLowerCase()}?`,
        [
          { text: 'Hủy', style: 'cancel' },
          {
            text: 'Xác nhận',
            onPress: () => applyDeviceToggle(device, value),
          },
        ],
      );
      return;
    }
    applyDeviceToggle(device, value);
  };

  const applyDeviceToggle = (device, value) => {
    if (!connected) {
      Alert.alert('Chưa kết nối', 'Kết nối Firebase trước khi điều khiển thiết bị.');
      return;
    }

    setDeviceState(device.key, value).then(() => {
      addActivity(device.icon, `${device.label} đã ${value ? 'bật' : 'tắt'}`);
    }).catch((error) => {
      console.error(`Không thể cập nhật thiết bị ${device.key} trên Firebase:`, error);
      Alert.alert('Không thể điều khiển', 'Firebase từ chối hoặc không thể lưu trạng thái thiết bị.');
    });
  };

  const runScene = (scene) => {
    if (!connected) {
      Alert.alert('Chưa kết nối', 'Kết nối Firebase trước khi kích hoạt kịch bản.');
      return;
    }

    const sceneChanges = {
      home: [
        ...LIGHT_KEYS.map((key) => [key, false]),
        ['light_living_room', true],
        ['light_kitchen', true],
        ['alarm_mode', false],
      ],
      away: [...LIGHT_KEYS.map((key) => [key, false]), ['fan', false], ['door', false], ['alarm_mode', true]],
      sleep: [
        ...LIGHT_KEYS.map((key) => [key, false]),
        ['light_bedroom', true],
        ['door', false],
        ['alarm_mode', true],
      ],
    };

    sceneChanges[scene].forEach(([key, value]) => {
      const device = DEVICES.find((item) => item.key === key);
      if (device) applyDeviceToggle(device, value);
    });
    addActivity(scene === 'home' ? '🏠' : scene === 'away' ? '🚗' : '🌙',
      scene === 'home' ? 'Đã kích hoạt cảnh Về nhà' : scene === 'away' ? 'Đã kích hoạt cảnh Ra khỏi nhà' : 'Đã kích hoạt cảnh Ngủ',
      'scene');
  };

  const toggleAutomation = (id) => {
    setAutomations((prev) => prev.map((item) => (
      item.id === id ? { ...item, enabled: !item.enabled } : item
    )));
  };

  const activeDeviceCount = Object.values(states).filter(Boolean).length;
  const temperature = sensor.temp == null ? '--' : sensor.temp;
  const humidity = sensor.hum == null ? '--' : sensor.hum;

  const renderHeader = (title, subtitle) => (
    <View style={styles.header}>
      <View>
        <Text style={styles.eyebrow}>NHA THONG MINH</Text>
        <Text style={styles.title}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      <View style={[styles.connectionPill, connected ? styles.connected : styles.disconnected]}>
        <View style={[styles.connectionDot, connected ? styles.dotConnected : styles.dotDisconnected]} />
        <Text style={[styles.connectionText, connected ? styles.connectedText : styles.disconnectedText]}>
          {connected ? 'Online' : 'Offline'}
        </Text>
      </View>
    </View>
  );

  const renderHome = () => (
    <>
      {renderHeader('Xin chào!', 'Mọi thứ trong nhà đang được theo dõi')}

      <View style={[styles.heroCard, darkMode && styles.heroCardDark]}>
        <View style={styles.heroTop}>
          <View>
            <Text style={styles.heroLabel}>NHÀ CỦA BẠN</Text>
            <Text style={styles.heroValue}>{activeDeviceCount} thiết bị đang bật</Text>
          </View>
          <Text style={styles.homeIcon}>🏠</Text>
        </View>
        <View style={styles.heroStats}>
          <View style={styles.heroStat}>
            <Text style={styles.heroStatIcon}>🌡️</Text>
            <View>
              <Text style={styles.heroStatValue}>{temperature}°C</Text>
              <Text style={styles.heroStatLabel}>Nhiệt độ</Text>
            </View>
          </View>
          <View style={styles.heroDivider} />
          <View style={styles.heroStat}>
            <Text style={styles.heroStatIcon}>💧</Text>
            <View>
              <Text style={styles.heroStatValue}>{humidity}%</Text>
              <Text style={styles.heroStatLabel}>Độ ẩm</Text>
            </View>
          </View>
        </View>
      </View>

      {sensor.gas_alarm ? (
        <Pressable style={styles.alertBanner} onPress={() => setActiveTab('activity')}>
          <Text style={styles.alertBannerIcon}>⚠️</Text>
          <View style={styles.alertBannerText}>
            <Text style={styles.alertBannerTitle}>Cảnh báo khí gas</Text>
            <Text style={styles.alertBannerSubtitle}>Kiểm tra ngay khu vực nhà bếp</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      ) : null}

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Kịch bản nhanh</Text>
      </View>
      <View style={styles.sceneGrid}>
        <Pressable style={styles.sceneCard} onPress={() => runScene('home')}>
          <Text style={styles.sceneIcon}>🏠</Text>
          <Text style={styles.sceneText}>Về nhà</Text>
        </Pressable>
        <Pressable style={styles.sceneCard} onPress={() => runScene('away')}>
          <Text style={styles.sceneIcon}>🚗</Text>
          <Text style={styles.sceneText}>Ra ngoài</Text>
        </Pressable>
        <Pressable style={styles.sceneCard} onPress={() => runScene('sleep')}>
          <Text style={styles.sceneIcon}>🌙</Text>
          <Text style={styles.sceneText}>Ngủ</Text>
        </Pressable>
      </View>

      <Pressable
        style={styles.sectionHeader}
        onPress={() => router.push('/environment')}
      >
        <Text style={styles.sectionTitle}>Môi trường</Text>
        <Text style={styles.sectionLink}>{sensor.motion ? 'Có người' : 'Không có người'}</Text>
      </Pressable>
      <View style={styles.metricGrid}>
        {[
          ['🌡️', 'Nhiệt độ', `${temperature}°C`, '#fff7ed', '#ea580c'],
          ['💧', 'Độ ẩm', `${humidity}%`, '#eff6ff', '#2563eb'],
          ['🧪', 'Khí gas', `${sensor.gas}`, sensor.gas_alarm ? '#fef2f2' : '#f0fdf4', sensor.gas_alarm ? '#dc2626' : '#16a34a'],
          ['☀️', 'Ánh sáng', `${sensor.light}`, '#fefce8', '#ca8a04'],
        ].map(([icon, label, value, background, color]) => (
          <Pressable
            key={label}
            style={[styles.metricCard, { backgroundColor: background }]}
            onPress={() => router.push('/environment')}
          >
            <Text style={styles.metricIcon}>{icon}</Text>
            <Text style={[styles.metricValue, { color }]}>{value}</Text>
            <Text style={styles.metricLabel}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.extraScreens}>
        <Pressable style={styles.extraScreenButton} onPress={() => router.push('/rooms')}>
          <Text style={styles.extraScreenText}>Xem chi tiết các phòng  ›</Text>
        </Pressable>
        <Pressable style={styles.extraScreenButton} onPress={() => router.push('/automations')}>
          <Text style={styles.extraScreenText}>Quản lý tự động hóa  ›</Text>
        </Pressable>
      </View>
    </>
  );

  const renderRooms = () => (
    <>
      {renderHeader('Phòng', 'Điều khiển thiết bị theo từng khu vực')}
      {ROOMS.map((room) => {
        const roomDevices = DEVICES.filter((device) => device.room === room.name);
        const onlineCount = roomDevices.filter((device) => states[device.key]).length;
        return (
          <View key={room.name} style={styles.roomCard}>
            <Pressable
              style={styles.roomHeader}
              onPress={() => router.push({ pathname: '/room/[name]', params: { name: room.name } })}
            >
              <View style={styles.roomTitleWrap}>
                <View style={styles.roomIconBox}>
                  <Text style={styles.roomIcon}>{room.icon}</Text>
                </View>
                <View>
                  <Text style={styles.roomTitle}>{room.name}</Text>
                  <Text style={styles.roomSubtitle}>{onlineCount}/{roomDevices.length} thiết bị đang bật</Text>
                </View>
              </View>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
            {roomDevices.map((device) => (
              <View key={device.key} style={styles.deviceRow}>
                <Pressable
                  style={styles.deviceTitleWrap}
                  onPress={() => router.push({ pathname: '/device/[key]', params: { key: device.key } })}
                >
                  <View style={[styles.deviceIcon, !!states[device.key] && styles.deviceIconActive]}>
                    <Text style={styles.deviceEmoji}>{device.icon}</Text>
                  </View>
                  <View>
                    <Text style={styles.deviceName}>{device.label}</Text>
                    <Text style={[styles.deviceStatus, !!states[device.key] && styles.deviceStatusActive]}>
                      {states[device.key] ? 'Đang bật' : 'Đang tắt'}
                    </Text>
                  </View>
                </Pressable>
                <Switch
                  value={!!states[device.key]}
                  onValueChange={(value) => toggleDevice(device, value)}
                  trackColor={{ false: '#d8dee9', true: '#2563eb' }}
                  thumbColor="#fff"
                />
              </View>
            ))}
          </View>
        );
      })}

      {(['Hệ thống']).map((roomName) => (
        <View key={roomName} style={styles.roomCardCompact}>
          <Text style={styles.roomTitle}>{roomName}</Text>
          {DEVICES.filter((device) => device.room === roomName).map((device) => (
            <View key={device.key} style={styles.deviceRow}>
              <View style={styles.deviceTitleWrap}>
                <View style={[styles.deviceIcon, !!states[device.key] && styles.deviceIconActive]}>
                  <Text style={styles.deviceEmoji}>{device.icon}</Text>
                </View>
                <Text style={styles.deviceName}>{device.label}</Text>
              </View>
              <Switch
                value={!!states[device.key]}
                onValueChange={(value) => toggleDevice(device, value)}
                trackColor={{ false: '#d8dee9', true: '#2563eb' }}
                thumbColor="#fff"
              />
            </View>
          ))}
        </View>
      ))}
    </>
  );

  const renderAutomation = () => (
    <>
      {renderHeader('Tự động hóa', 'Nhà vận hành theo thói quen của bạn')}
      <View style={styles.settingsCard}>
        {[
          ['🌡️', 'Ngưỡng quạt', '/settings/fan'],
          ['⚠️', 'Ngưỡng khí gas', '/settings/alerts'],
          ['☀️', 'Đèn theo ánh sáng', '/settings/light'],
        ].map(([icon, title, route]) => (
          <Pressable key={title} style={styles.settingsLink} onPress={() => router.push(route)}>
            <Text style={styles.settingsLinkIcon}>{icon}</Text>
            <View style={styles.settingsLinkText}>
              <Text style={styles.settingTitle}>{title}</Text>
              <Text style={styles.settingSubtitle}>Chạm để xem và chỉnh ngưỡng</Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        ))}
      </View>
      <Pressable
        style={styles.addAutomation}
        onPress={() => Alert.alert('Tự động hóa', 'Chọn điều kiện và thiết bị để tạo kịch bản mới.')}
      >
        <Text style={styles.addAutomationIcon}>＋</Text>
        <Text style={styles.addAutomationText}>Tạo tự động hóa</Text>
      </Pressable>

      {automations.map((automation) => (
        <View key={automation.id} style={styles.automationCard}>
          <View style={[styles.automationIcon, automation.enabled && styles.automationIconActive]}>
            <Text style={styles.automationEmoji}>{automation.icon}</Text>
          </View>
          <Pressable
            style={styles.automationTextWrap}
            onPress={() => router.push({ pathname: '/automation/[id]', params: { id: String(automation.id) } })}
          >
            <Text style={styles.automationTitle}>{automation.title}</Text>
            <Text style={styles.automationDetail}>{automation.detail}</Text>
          </Pressable>
          <Switch
            value={automation.enabled}
            onValueChange={() => toggleAutomation(automation.id)}
            trackColor={{ false: '#d8dee9', true: '#2563eb' }}
            thumbColor="#fff"
          />
        </View>
      ))}
    </>
  );

  const renderActivity = () => (
    <>
      {renderHeader('Hoạt động', 'Nhật ký thiết bị và cảnh báo')}
      <View style={styles.activitySummary}>
        <View>
          <Text style={styles.activitySummaryValue}>{activities.length}</Text>
          <Text style={styles.activitySummaryLabel}>Hoạt động gần đây</Text>
        </View>
        <View style={styles.activitySummaryBadge}>
          <Text style={styles.activitySummaryBadgeText}>{sensor.gas_alarm ? '1 cảnh báo' : 'Không có cảnh báo'}</Text>
        </View>
      </View>

      {activities.map((activity, index) => (
        <View key={`${activity.id}-${index}`} style={styles.activityRow}>
          <View style={[
            styles.activityIcon,
            activity.type === 'alert' && styles.activityIconAlert,
          ]}>
            <Text style={styles.activityEmoji}>{activity.icon}</Text>
          </View>
          <View style={styles.activityTextWrap}>
            <Text style={styles.activityTitle}>{activity.title}</Text>
            <Text style={styles.activityTime}>{activity.time}</Text>
          </View>
        </View>
      ))}
    </>
  );

  const updateAccountStatus = async (uid, status) => {
    if (currentUser?.role !== 'admin' || !['approved', 'rejected'].includes(status)) {
      return;
    }
    try {
      await update(ref(realtimeDatabase, `members/${uid}`), { status });
    } catch (error) {
      console.error(`Không thể cập nhật quyền thành viên ${uid}:`, error);
      Alert.alert('Không thể cập nhật', 'Firebase từ chối thao tác hoặc đang mất kết nối.');
    }
  };

  useEffect(() => {
    updateSmartHomeBridge({
      authReady: !authLoading,
      accounts,
      activities,
      automations,
      connected,
      currentUser,
      deviceStatus,
      devices: DEVICES,
      firebaseError,
      automationConfig,
      gasThreshold: automationConfig.gas_on_threshold,
      rooms: ROOMS,
      states,
      sensor,
      actions: {
        toggleDevice: (key, value) => {
          const device = DEVICES.find((item) => item.key === key);
          if (device) toggleDevice(device, value);
        },
        toggleAutomation,
        updateAccountStatus,
        saveAutomationConfig: (config) => saveAutomationConfig(config),
      },
    });
  }, [
    authLoading,
    accounts,
    activities,
    automations,
    connected,
    currentUser,
    deviceStatus,
    firebaseError,
    automationConfig,
    states,
    sensor,
    toggleDevice,
    toggleAutomation,
    updateAccountStatus,
  ]);

  useEffect(() => {
    if (routeParams.tab === 'settings') setActiveTab('settings');
  }, [routeParams.tab]);

  const renderSettings = () => (
    <>
      {renderHeader('Cài đặt', 'Quản lý nhà và thông báo')}
      <Pressable style={styles.profileCard} onPress={() => router.push('/profile')}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>
            {(currentUser?.name || 'Người dùng')
              .split(' ')
              .map((part) => part[0])
              .join('')
              .substring(0, 2)
              .toUpperCase()}
          </Text>
        </View>
        <View>
          <Text style={styles.profileName}>{currentUser?.name || 'Ngôi nhà của tôi'}</Text>
          <Text style={styles.profileSubtitle}>
            {currentUser?.email || 'Chủ nhà'}
            {' • '}
            {currentUser?.role === 'admin' ? 'Quản trị viên' : 'Thành viên'}
            {' • '}
            {DEVICES.length}
            {' thiết bị'}
          </Text>
        </View>
      </Pressable>

      {currentUser?.role === 'admin' ? (
        <View style={styles.settingsCard}>
          <Text style={styles.settingsCardTitle}>Tài khoản chờ cấp quyền</Text>
          {accounts.filter((account) => account.status === 'pending').length === 0 ? (
            <Text style={styles.emptyMemberText}>Không có yêu cầu mới</Text>
          ) : (
            accounts
              .filter((account) => account.status === 'pending')
              .map((account) => (
                <View key={account.uid} style={styles.memberRow}>
                  <View style={styles.memberInfo}>
                    <Text style={styles.memberName}>{account.name}</Text>
                    <Text style={styles.memberEmail}>{account.email}</Text>
                  </View>
                  <Pressable
                    style={styles.approveButton}
                    onPress={() => updateAccountStatus(account.uid, 'approved')}
                  >
                    <Text style={styles.approveButtonText}>Duyệt</Text>
                  </Pressable>
                  <Pressable
                    style={styles.rejectButton}
                    onPress={() => updateAccountStatus(account.uid, 'rejected')}
                  >
                    <Text style={styles.rejectButtonText}>Từ chối</Text>
                  </Pressable>
                </View>
              ))
          )}
        </View>
      ) : null}

      <View style={styles.settingsCard}>
        <View style={styles.settingRow}>
          <View>
            <Text style={styles.settingTitle}>Thông báo cảnh báo</Text>
            <Text style={styles.settingSubtitle}>Popup khi phát hiện gas hoặc chuyển động</Text>
          </View>
          <Switch
            value={notifications}
            onValueChange={setNotifications}
            trackColor={{ false: '#d8dee9', true: '#2563eb' }}
            thumbColor="#fff"
          />
        </View>
        <View style={styles.settingRow}>
          <View>
            <Text style={styles.settingTitle}>Giao diện tối</Text>
            <Text style={styles.settingSubtitle}>Thay đổi màu nền trong ứng dụng</Text>
          </View>
          <Switch
            value={darkMode}
            onValueChange={setDarkMode}
            trackColor={{ false: '#d8dee9', true: '#2563eb' }}
            thumbColor="#fff"
          />
        </View>
      </View>

      <View style={styles.settingsCard}>
        {[
          ['🌡️', 'Điều chỉnh ngưỡng quạt', '/settings/fan'],
          ['⚠️', 'Điều chỉnh ngưỡng khí gas', '/settings/alerts'],
          ['☀️', 'Tự động đèn theo ánh sáng', '/settings/light'],
        ].map(([icon, title, route]) => (
          <Pressable key={title} style={styles.settingsLink} onPress={() => router.push(route)}>
            <Text style={styles.settingsLinkIcon}>{icon}</Text>
            <View style={styles.settingsLinkText}>
              <Text style={styles.settingTitle}>{title}</Text>
              <Text style={styles.settingSubtitle}>Cài đặt được đồng bộ với ESP32</Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.settingsCard}>
        {[
          ['👥', 'Thành viên trong nhà', 'Quản lý quyền truy cập'],
          ['🔥', 'Firebase', 'Realtime Database'],
          ['ℹ️', 'Thông tin ứng dụng', 'Phiên bản 1.0.0'],
        ].map(([icon, title, subtitle]) => (
          <Pressable
            key={title}
            style={styles.settingsLink}
            onPress={() => {
              const destinations = {
                'Thành viên trong nhà': '/members',
                Firebase: '/network',
                'Thông tin ứng dụng': '/about',
              };
              router.push(destinations[title]);
            }}
          >
            <Text style={styles.settingsLinkIcon}>{icon}</Text>
            <View style={styles.settingsLinkText}>
              <Text style={styles.settingTitle}>{title}</Text>
              <Text style={styles.settingSubtitle}>{subtitle}</Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        ))}
      </View>

      <Pressable style={styles.logoutButton} onPress={logout}>
        <Ionicons name="log-out-outline" size={18} color="#dc2626" />
        <Text style={styles.logoutText}>Đăng xuất</Text>
      </Pressable>
    </>
  );

  const renderActiveTab = () => {
    if (activeTab === 'rooms') return renderRooms();
    if (activeTab === 'automation') return renderAutomation();
    if (activeTab === 'activity') return renderActivity();
    if (activeTab === 'settings') return renderSettings();
    return renderHome();
  };

  if (authLoading) {
    return (
      <SafeAreaView style={styles.authContainer}>
        <StatusBar barStyle="dark-content" backgroundColor="#f4f7fb" />
        <View style={styles.authLoading}>
          <View style={styles.authLogo}>
            <Ionicons name="home" size={34} color="#2563eb" />
          </View>
          <Text style={styles.authLoadingText}>Đang tải...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!isAuthenticated) {
    const isRegister = authMode === 'register';

    return (
      <SafeAreaView style={styles.authContainer}>
        <StatusBar barStyle="dark-content" backgroundColor="#f4f7fb" />
        <ScrollView
          contentContainerStyle={styles.authScroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.authHeader}>
            <View style={styles.authLogo}>
              <Ionicons name="home" size={34} color="#2563eb" />
            </View>
            <Text style={styles.authBrand}>NHA THONG MINH</Text>
          </View>

          <View style={styles.authTitleWrap}>
            <Text style={styles.authTitle}>
              {isRegister ? 'Tạo tài khoản' : 'Chào mừng trở lại'}
            </Text>
            <Text style={styles.authSubtitle}>
              {isRegister
                ? 'Đăng ký để quản lý ngôi nhà của bạn'
                : 'Đăng nhập để điều khiển ngôi nhà'}
            </Text>
          </View>

          {isRegister ? (
            <View style={styles.authField}>
              <Text style={styles.authLabel}>Họ và tên</Text>
              <View style={styles.authInputWrap}>
                <Ionicons name="person-outline" size={18} color="#98a2b3" />
                <TextInput
                  value={authName}
                  onChangeText={setAuthName}
                  placeholder="Nguyễn Văn A"
                  placeholderTextColor="#b0b7c3"
                  style={styles.authInput}
                  autoCapitalize="words"
                />
              </View>
            </View>
          ) : null}

          <View style={styles.authField}>
            <Text style={styles.authLabel}>Email</Text>
            <View style={styles.authInputWrap}>
              <Ionicons name="mail-outline" size={18} color="#98a2b3" />
              <TextInput
                value={authEmail}
                onChangeText={setAuthEmail}
                placeholder="email@example.com"
                placeholderTextColor="#b0b7c3"
                style={styles.authInput}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
          </View>

          <View style={styles.authField}>
            <Text style={styles.authLabel}>Mật khẩu</Text>
            <View style={styles.authInputWrap}>
              <Ionicons name="lock-closed-outline" size={18} color="#98a2b3" />
              <TextInput
                value={authPassword}
                onChangeText={setAuthPassword}
                placeholder="Ít nhất 6 ký tự"
                placeholderTextColor="#b0b7c3"
                style={styles.authInput}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
              />
              <Pressable
                onPress={() => setShowPassword((value) => !value)}
                hitSlop={8}
              >
                <Ionicons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={18}
                  color="#98a2b3"
                />
              </Pressable>
            </View>
          </View>

          <Pressable style={styles.authSubmit} onPress={submitAuth}>
            <Text style={styles.authSubmitText}>
              {isRegister ? 'Đăng ký' : 'Đăng nhập'}
            </Text>
          </Pressable>

          <View style={styles.authSwitchRow}>
            <Text style={styles.authSwitchText}>
              {isRegister ? 'Đã có tài khoản?' : 'Chưa có tài khoản?'}
            </Text>
            <Pressable
              onPress={() => {
                setAuthMode(isRegister ? 'login' : 'register');
                setAuthPassword('');
              }}
            >
              <Text style={styles.authSwitchLink}>
                {isRegister ? 'Đăng nhập' : 'Đăng ký ngay'}
              </Text>
            </Pressable>
          </View>

          <Text style={styles.authNote}>
            Tài khoản cần xác minh email và được admin duyệt trước khi điều khiển thiết bị.
          </Text>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, darkMode && styles.containerDark]}>
      <StatusBar
        barStyle={darkMode ? 'light-content' : 'dark-content'}
        backgroundColor={darkMode ? '#0f172a' : '#f4f7fb'}
      />
      {!connected ? (
        <Pressable
          style={styles.offlineBar}
          onPress={() => {
            setFirebaseError('');
            setRetryCount((count) => count + 1);
          }}
        >
          <Text style={styles.offlineText}>
            {firebaseError
              ? 'Mất kết nối Firebase • Chạm để thử lại'
              : 'Đang kết nối Firebase...'}
          </Text>
        </Pressable>
      ) : null}
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {renderActiveTab()}
      </ScrollView>
      <View style={styles.tabBar}>
        {TABS.map((tab) => (
          <Pressable
            key={tab.key}
            style={styles.tabItem}
            onPress={() => setActiveTab(tab.key)}
          >
            <Ionicons
              name={tab.icon}
              size={21}
              color={activeTab === tab.key ? '#2563eb' : '#98a2b3'}
              style={styles.tabIcon}
            />
            <Text style={[styles.tabLabel, activeTab === tab.key && styles.tabLabelActive]}>
              {tab.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  authContainer: { flex: 1, backgroundColor: '#f4f7fb' },
  authLoading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  authLoadingText: { color: '#64748b', fontSize: 13, marginTop: 12 },
  authScroll: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 46,
    paddingBottom: 32,
  },
  authHeader: { alignItems: 'center', marginBottom: 42 },
  authLogo: {
    width: 68,
    height: 68,
    borderRadius: 22,
    backgroundColor: '#dbeafe',
    alignItems: 'center',
    justifyContent: 'center',
  },
  authBrand: {
    color: '#2563eb',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 1.5,
    marginTop: 12,
  },
  authTitleWrap: { marginBottom: 24 },
  authTitle: { color: '#172033', fontSize: 28, fontWeight: '800' },
  authSubtitle: { color: '#7a8599', fontSize: 13, marginTop: 6 },
  authField: { marginBottom: 14 },
  authLabel: { color: '#344054', fontSize: 12, fontWeight: '700', marginBottom: 7 },
  authInputWrap: {
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e4e7ec',
    backgroundColor: '#fff',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  authInput: { flex: 1, height: '100%', color: '#172033', paddingHorizontal: 9 },
  authSubmit: {
    height: 52,
    borderRadius: 14,
    backgroundColor: '#2563eb',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  authSubmitText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  authSwitchRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 20,
  },
  authSwitchText: { color: '#7a8599', fontSize: 12 },
  authSwitchLink: { color: '#2563eb', fontSize: 12, fontWeight: '800', marginLeft: 5 },
  authNote: {
    color: '#98a2b3',
    fontSize: 10,
    textAlign: 'center',
    lineHeight: 16,
    marginTop: 30,
  },
  container: { flex: 1, backgroundColor: '#f4f7fb' },
  containerDark: { backgroundColor: '#0f172a' },
  scroll: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 100 },
  offlineBar: {
    backgroundColor: '#fee2e2',
    paddingVertical: 7,
    alignItems: 'center',
  },
  offlineText: { color: '#b91c1c', fontSize: 12, fontWeight: '700' },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginTop: 8,
    marginBottom: 18,
  },
  eyebrow: { color: '#2563eb', fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  title: { color: '#172033', fontSize: 28, fontWeight: '800', marginTop: 3 },
  subtitle: { color: '#7a8599', fontSize: 13, marginTop: 3 },
  connectionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginTop: 12,
  },
  connected: { backgroundColor: '#dcfce7' },
  disconnected: { backgroundColor: '#fee2e2' },
  connectionDot: { width: 7, height: 7, borderRadius: 4, marginRight: 6 },
  dotConnected: { backgroundColor: '#16a34a' },
  dotDisconnected: { backgroundColor: '#dc2626' },
  connectionText: { fontSize: 11, fontWeight: '700' },
  connectedText: { color: '#15803d' },
  disconnectedText: { color: '#b91c1c' },
  heroCard: {
    backgroundColor: '#2563eb',
    borderRadius: 24,
    padding: 20,
    marginBottom: 14,
  },
  heroCardDark: { backgroundColor: '#1d4ed8' },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroLabel: { color: '#bfdbfe', fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  heroValue: { color: '#fff', fontSize: 17, fontWeight: '800', marginTop: 5 },
  homeIcon: { fontSize: 34 },
  heroStats: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.13)',
    borderRadius: 16,
    paddingVertical: 14,
    marginTop: 16,
  },
  heroStat: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 },
  heroStatIcon: { fontSize: 20, marginRight: 8 },
  heroStatValue: { color: '#fff', fontSize: 17, fontWeight: '800' },
  heroStatLabel: { color: '#dbeafe', fontSize: 10, marginTop: 2 },
  heroDivider: { width: 1, height: 38, backgroundColor: 'rgba(255,255,255,0.18)' },
  alertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 16,
    padding: 14,
    marginBottom: 16,
  },
  alertBannerIcon: { fontSize: 22, marginRight: 10 },
  alertBannerText: { flex: 1 },
  alertBannerTitle: { color: '#b91c1c', fontSize: 14, fontWeight: '800' },
  alertBannerSubtitle: { color: '#ef4444', fontSize: 12, marginTop: 2 },
  chevron: { color: '#94a3b8', fontSize: 28, lineHeight: 28 },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 5,
    marginBottom: 10,
  },
  sectionTitle: { color: '#172033', fontSize: 17, fontWeight: '800' },
  sectionLink: { color: '#2563eb', fontSize: 12, fontWeight: '700' },
  sceneGrid: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  sceneCard: {
    width: '31.5%',
    backgroundColor: '#fff',
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#edf0f5',
  },
  sceneIcon: { fontSize: 24 },
  sceneText: { color: '#344054', fontSize: 12, fontWeight: '700', marginTop: 7 },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  metricCard: {
    width: '48%',
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
  },
  metricIcon: { fontSize: 19 },
  metricValue: { fontSize: 21, fontWeight: '800', marginTop: 8 },
  metricLabel: { color: '#667085', fontSize: 11, marginTop: 2 },
  extraScreens: { marginBottom: 10 },
  extraScreenButton: {
    backgroundColor: '#fff',
    borderRadius: 13,
    paddingHorizontal: 14,
    paddingVertical: 13,
    marginBottom: 8,
  },
  extraScreenText: { color: '#2563eb', fontSize: 12, fontWeight: '800' },
  roomCard: {
    backgroundColor: '#fff',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingTop: 14,
    marginBottom: 12,
  },
  roomCardCompact: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 14,
    marginBottom: 12,
  },
  roomHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  roomTitleWrap: { flexDirection: 'row', alignItems: 'center' },
  roomIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#eff6ff',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  roomIcon: { fontSize: 22 },
  roomTitle: { color: '#172033', fontSize: 15, fontWeight: '800' },
  roomSubtitle: { color: '#98a2b3', fontSize: 11, marginTop: 3 },
  deviceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 11,
  },
  deviceTitleWrap: { flexDirection: 'row', alignItems: 'center' },
  deviceIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#f2f4f7',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 9,
  },
  deviceIconActive: { backgroundColor: '#dbeafe' },
  deviceEmoji: { fontSize: 17 },
  deviceName: { color: '#344054', fontSize: 14, fontWeight: '700', marginRight: 5 },
  deviceStatus: { color: '#98a2b3', fontSize: 10, marginTop: 2 },
  deviceStatusActive: { color: '#2563eb' },
  addAutomation: {
    height: 48,
    borderRadius: 14,
    backgroundColor: '#2563eb',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  addAutomationIcon: { color: '#fff', fontSize: 22, marginRight: 7 },
  addAutomationText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  automationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 13,
    marginBottom: 10,
  },
  automationIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: '#f2f4f7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  automationIconActive: { backgroundColor: '#dbeafe' },
  automationEmoji: { fontSize: 20 },
  automationTextWrap: { flex: 1, marginHorizontal: 10 },
  automationTitle: { color: '#344054', fontSize: 14, fontWeight: '800' },
  automationDetail: { color: '#98a2b3', fontSize: 11, marginTop: 3 },
  activitySummary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
  },
  activitySummaryValue: { color: '#172033', fontSize: 24, fontWeight: '800' },
  activitySummaryLabel: { color: '#98a2b3', fontSize: 11, marginTop: 2 },
  activitySummaryBadge: { backgroundColor: '#eff6ff', borderRadius: 20, paddingHorizontal: 10, paddingVertical: 7 },
  activitySummaryBadgeText: { color: '#2563eb', fontSize: 11, fontWeight: '700' },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
  },
  activityIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#eff6ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  activityIconAlert: { backgroundColor: '#fee2e2' },
  activityEmoji: { fontSize: 18 },
  activityTextWrap: { flex: 1, marginLeft: 10 },
  activityTitle: { color: '#344054', fontSize: 13, fontWeight: '700' },
  activityTime: { color: '#98a2b3', fontSize: 10, marginTop: 3 },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#2563eb',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  avatarText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  profileName: { color: '#172033', fontSize: 15, fontWeight: '800' },
  profileSubtitle: { color: '#98a2b3', fontSize: 11, marginTop: 3 },
  settingsCard: { backgroundColor: '#fff', borderRadius: 16, paddingHorizontal: 14, marginBottom: 12 },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
  },
  settingTitle: { color: '#344054', fontSize: 13, fontWeight: '700' },
  settingSubtitle: { color: '#98a2b3', fontSize: 10, marginTop: 3, maxWidth: 260 },
  fanSettingDescription: { flex: 1, paddingRight: 8 },
  fanThresholdInputs: { flexDirection: 'row', justifyContent: 'space-between', paddingBottom: 12 },
  fanThresholdField: { width: '48%' },
  thresholdLabel: { color: '#667085', fontSize: 10, fontWeight: '700', marginBottom: 6 },
  fanSaveButton: {
    height: 42,
    borderRadius: 10,
    backgroundColor: '#2563eb',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  settingsCardTitle: { color: '#344054', fontSize: 13, fontWeight: '800', paddingTop: 14 },
  emptyMemberText: { color: '#98a2b3', fontSize: 12, paddingVertical: 14 },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
  },
  memberInfo: { flex: 1, paddingRight: 8 },
  memberName: { color: '#344054', fontSize: 13, fontWeight: '800' },
  memberEmail: { color: '#98a2b3', fontSize: 10, marginTop: 2 },
  approveButton: {
    backgroundColor: '#dcfce7',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  approveButtonText: { color: '#15803d', fontSize: 10, fontWeight: '800' },
  rejectButton: {
    backgroundColor: '#fee2e2',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 7,
    marginLeft: 6,
  },
  rejectButtonText: { color: '#b91c1c', fontSize: 10, fontWeight: '800' },
  thresholdRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  thresholdInput: {
    flex: 1,
    height: 42,
    borderWidth: 1,
    borderColor: '#e4e7ec',
    borderRadius: 10,
    paddingHorizontal: 12,
    color: '#344054',
  },
  saveButton: {
    height: 42,
    borderRadius: 10,
    backgroundColor: '#2563eb',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    marginLeft: 8,
  },
  saveButtonText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  settingsLink: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
  },
  settingsLinkIcon: { fontSize: 18, width: 32 },
  settingsLinkText: { flex: 1 },
  logoutButton: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fff',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  logoutText: { color: '#dc2626', fontSize: 13, fontWeight: '800', marginLeft: 8 },
  tabBar: {
    height: 82,
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#edf0f5',
  },
  tabItem: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  tabIcon: { color: '#98a2b3', fontSize: 20, lineHeight: 22 },
  tabIconActive: { color: '#2563eb' },
  tabLabel: { color: '#98a2b3', fontSize: 9, fontWeight: '700', marginTop: 4 },
  tabLabelActive: { color: '#2563eb' },
});