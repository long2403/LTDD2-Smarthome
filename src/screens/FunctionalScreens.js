import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSmartHomeBridge } from '../smart-home-bridge';

function Page({ title, subtitle, children }) {
  const { authReady, currentUser } = useSmartHomeBridge();
  useEffect(() => {
    if (authReady && !currentUser) router.replace('/');
  }, [authReady, currentUser]);

  return (
    <ScrollView contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}>
      <Text style={styles.title}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      {children}
    </ScrollView>
  );
}

function Card({ children, style }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

function RowLink({ icon, title, detail, onPress }) {
  return (
    <Pressable style={styles.row} onPress={onPress}>
      <View style={styles.rowIcon}>
        <Text style={styles.emoji}>{icon}</Text>
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle}>{title}</Text>
        {detail ? <Text style={styles.rowDetail}>{detail}</Text> : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color="#98a2b3" />
    </Pressable>
  );
}

function Metric({ icon, label, value, color = '#2563eb' }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricIcon}>{icon}</Text>
      <Text style={[styles.metricValue, { color }]}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

export function EnvironmentScreen() {
  const { sensor, connected } = useSmartHomeBridge();
  return (
    <Page title="Môi trường" subtitle="Thông số mới nhất từ cảm biến nhà">
      <View style={styles.metricGrid}>
        <Metric icon="🌡️" label="Nhiệt độ" value={sensor.temp == null ? '--°C' : `${sensor.temp}°C`} color="#ea580c" />
        <Metric icon="💧" label="Độ ẩm" value={sensor.hum == null ? '--%' : `${sensor.hum}%`} />
        <Metric icon="🧪" label="Khí gas" value={sensor.gas ?? '--'} color={sensor.gas_alarm ? '#dc2626' : '#16a34a'} />
        <Metric icon="☀️" label="Ánh sáng" value={sensor.light ?? '--'} color="#ca8a04" />
      </View>
      <Card>
        <Text style={styles.cardTitle}>Trạng thái cảm biến</Text>
        <InfoRow label="Firebase Realtime Database" value={connected ? 'Đang kết nối' : 'Mất kết nối'} />
        <InfoRow label="Chuyển động" value={sensor.motion ? 'Phát hiện người' : 'Không phát hiện'} />
        <InfoRow label="Cảnh báo gas" value={sensor.gas_alarm ? 'Đang cảnh báo' : 'Bình thường'} />
      </Card>
      <RowLink icon="📈" title="Lịch sử hoạt động" detail="Xem cảnh báo và thao tác thiết bị" onPress={() => router.push('/activity')} />
    </Page>
  );
}

function InfoRow({ label, value }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

function ConfigNumberInput({ label, value, onChangeText, unit }) {
  return (
    <View style={styles.configField}>
      <Text style={styles.infoLabel}>{label}</Text>
      <View style={styles.configInputWrap}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          keyboardType="decimal-pad"
          style={styles.configInput}
          selectTextOnFocus
        />
        <Text style={styles.configUnit}>{unit}</Text>
      </View>
    </View>
  );
}

function ConfigSwitch({ label, detail, value, onValueChange }) {
  return (
    <View style={styles.configSwitch}>
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle}>{label}</Text>
        <Text style={styles.rowDetail}>{detail}</Text>
      </View>
      <Switch value={value} onValueChange={onValueChange} />
    </View>
  );
}

function SaveConfigButton({ onPress }) {
  return (
    <Pressable style={styles.saveConfigButton} onPress={onPress}>
      <Text style={styles.saveConfigText}>Lưu cài đặt</Text>
    </Pressable>
  );
}

async function saveConfig(actions, values) {
  if (!actions.saveAutomationConfig) {
    Alert.alert('Chưa sẵn sàng', 'Không thể lưu cài đặt vào Firebase lúc này.');
    return;
  }
  try {
    await actions.saveAutomationConfig(values);
    Alert.alert('Đã lưu', 'ESP32 sẽ nhận cài đặt mới trong tối đa khoảng 10 giây.');
  } catch (error) {
    console.error('Không thể lưu cấu hình tự động hóa:', error);
    Alert.alert('Không thể lưu', 'Kiểm tra kết nối Firebase rồi thử lại.');
  }
}

export function RoomsScreen() {
  const { rooms, devices, states } = useSmartHomeBridge();
  return (
    <Page title="Các phòng" subtitle="Chọn phòng để xem và điều khiển thiết bị">
      {rooms.map((room) => {
        const roomDevices = devices.filter((device) => device.room === room.name);
        const onCount = roomDevices.filter((device) => states[device.key]).length;
        return (
          <Card key={room.name}>
            <RowLink
              icon={room.icon}
              title={room.name}
              detail={`${roomDevices.length} thiết bị • ${onCount} đang bật`}
              onPress={() => router.push({ pathname: '/room/[name]', params: { name: room.name } })}
            />
          </Card>
        );
      })}
    </Page>
  );
}

export function RoomDetailScreen() {
  const params = useLocalSearchParams();
  const roomName = Array.isArray(params.name) ? params.name[0] : params.name;
  const { devices, states, actions } = useSmartHomeBridge();
  const roomDevices = devices.filter((device) => device.room === roomName);

  return (
    <Page title={roomName || 'Phòng'} subtitle="Thiết bị trong khu vực">
      {roomDevices.length === 0 ? (
        <Card><Text style={styles.empty}>Phòng này chưa có thiết bị.</Text></Card>
      ) : roomDevices.map((device) => (
        <Card key={device.key}>
          <View style={styles.deviceRow}>
            <Pressable
              style={styles.rowBody}
              onPress={() => router.push({ pathname: '/device/[key]', params: { key: device.key } })}
            >
              <Text style={styles.rowTitle}>{device.icon}  {device.label}</Text>
              <Text style={styles.rowDetail}>{states[device.key] ? 'Đang bật' : 'Đang tắt'} • Xem chi tiết</Text>
            </Pressable>
            <Switch
              value={!!states[device.key]}
              onValueChange={(value) => actions.toggleDevice?.(device.key, value)}
            />
          </View>
        </Card>
      ))}
    </Page>
  );
}

export function DeviceDetailScreen() {
  const params = useLocalSearchParams();
  const key = Array.isArray(params.key) ? params.key[0] : params.key;
  const { devices, states, actions, connected } = useSmartHomeBridge();
  const device = devices.find((item) => item.key === key);
  if (!device) return <Page title="Thiết bị"><Card><Text style={styles.empty}>Không tìm thấy thiết bị.</Text></Card></Page>;

  return (
    <Page title={device.label} subtitle={`${device.room} • Điều khiển thiết bị`}>
      <Card style={styles.deviceHero}>
        <Text style={styles.deviceHeroIcon}>{device.icon}</Text>
        <Text style={styles.deviceHeroStatus}>{states[device.key] ? 'Đang bật' : 'Đang tắt'}</Text>
        <Text style={styles.rowDetail}>{connected ? 'Đã kết nối Firebase' : 'Đang chờ kết nối Firebase'}</Text>
        <Switch
          value={!!states[device.key]}
          onValueChange={(value) => actions.toggleDevice?.(device.key, value)}
        />
      </Card>
      <Card>
        <InfoRow label="Phòng" value={device.room} />
        <InfoRow label="Mã thiết bị" value={device.key} />
        <InfoRow label="Kết nối" value={connected ? 'Online' : 'Offline'} />
      </Card>
    </Page>
  );
}

export function AutomationsScreen() {
  const { automations } = useSmartHomeBridge();
  return (
    <Page title="Tự động hóa" subtitle="Quản lý các quy tắc và chế độ trong nhà">
      <Card>
        <RowLink icon="🌡️" title="Điều khiển quạt theo cảm biến" detail="Cài ngưỡng nhiệt độ và độ ẩm" onPress={() => router.push('/settings/fan')} />
        <RowLink icon="⚠️" title="Cảnh báo gas" detail="Cài đặt ngưỡng cảnh báo" onPress={() => router.push('/settings/alerts')} />
        <RowLink icon="☀️" title="Đèn theo ánh sáng" detail="Tắt đèn ban ngày, bật đèn phòng khách ban đêm" onPress={() => router.push('/settings/light')} />
      </Card>
      {automations.map((automation) => (
        <Card key={automation.id}>
          <RowLink
            icon={automation.icon}
            title={automation.title}
            detail={automation.enabled ? 'Đang bật • Chạm để xem' : 'Đang tắt • Chạm để xem'}
            onPress={() => router.push({ pathname: '/automation/[id]', params: { id: String(automation.id) } })}
          />
        </Card>
      ))}
    </Page>
  );
}

export function AutomationDetailScreen() {
  const params = useLocalSearchParams();
  const id = Number(Array.isArray(params.id) ? params.id[0] : params.id);
  const { automations, actions } = useSmartHomeBridge();
  const automation = automations.find((item) => item.id === id);
  if (!automation) return <Page title="Tự động hóa"><Card><Text style={styles.empty}>Không tìm thấy quy tắc.</Text></Card></Page>;

  return (
    <Page title={automation.title} subtitle="Chi tiết quy tắc">
      <Card>
        <Text style={styles.cardTitle}>{automation.icon}  {automation.title}</Text>
        <Text style={styles.rowDetail}>{automation.detail}</Text>
        <View style={styles.infoRow}>
          <Text style={styles.infoValue}>{automation.enabled ? 'Đang bật' : 'Đang tắt'}</Text>
          <Switch
            value={automation.enabled}
            onValueChange={() => actions.toggleAutomation?.(automation.id)}
          />
        </View>
      </Card>
    </Page>
  );
}

export function ActivityScreen() {
  const { activities } = useSmartHomeBridge();
  return (
    <Page title="Lịch sử hoạt động" subtitle="Các sự kiện gần đây trên hệ thống">
      {activities.length === 0 ? (
        <Card><Text style={styles.empty}>Chưa có hoạt động nào.</Text></Card>
      ) : activities.map((item, index) => (
        <Card key={`${item.id}-${index}`}>
          <View style={styles.row}>
            <View style={styles.rowIcon}>
              <Text style={styles.emoji}>{item.icon}</Text>
            </View>
            <View style={styles.rowBody}>
              <Text style={styles.rowTitle}>{item.title}</Text>
              <Text style={styles.rowDetail}>{item.time} • {item.type}</Text>
            </View>
          </View>
        </Card>
      ))}
    </Page>
  );
}

export function AlertSettingsScreen() {
  const bridge = useSmartHomeBridge();
  return (
    <AlertSettingsForm
      key={bridge.automationConfig.gas_on_threshold}
      sensor={bridge.sensor}
      automationConfig={bridge.automationConfig}
      actions={bridge.actions}
    />
  );
}

function AlertSettingsForm({ sensor, automationConfig, actions }) {
  const [threshold, setThreshold] = useState(String(automationConfig.gas_on_threshold));

  const save = () => {
    const value = Number(threshold);
    if (!Number.isInteger(value) || value < 100 || value > 4095) {
      Alert.alert('Ngưỡng không hợp lệ', 'Nhập giá trị ADC từ 100 đến 4095.');
      return;
    }
    saveConfig(actions, { gas_on_threshold: value });
  };

  return (
    <Page title="Cảnh báo an toàn" subtitle="Trạng thái an toàn và ngưỡng cảm biến">
      <Card>
        <InfoRow label="Trạng thái gas" value={sensor.gas_alarm ? 'Cảnh báo' : 'Bình thường'} />
        <InfoRow label="Giá trị gas hiện tại" value={String(sensor.gas ?? '--')} />
        <ConfigNumberInput label="Bật còi khi đạt ngưỡng" value={threshold} onChangeText={setThreshold} unit="ADC" />
        <SaveConfigButton onPress={save} />
      </Card>
      <Card>
        <Text style={styles.cardTitle}>Còi báo động</Text>
        <Text style={styles.rowDetail}>Bật còi khi gas đạt hoặc vượt ngưỡng; tắt còi ngay khi gas xuống dưới chính ngưỡng đó.</Text>
      </Card>
    </Page>
  );
}

export function FanSettingsScreen() {
  const bridge = useSmartHomeBridge();
  const config = bridge.automationConfig;
  return (
    <FanSettingsForm
      key={`${config.auto_fan_enabled}-${config.fan_temp_on}-${config.fan_hum_on}`}
      states={bridge.states}
      sensor={bridge.sensor}
      automationConfig={config}
      actions={bridge.actions}
    />
  );
}

function FanSettingsForm({ states, sensor, automationConfig, actions }) {
  const [enabled, setEnabled] = useState(automationConfig.auto_fan_enabled);
  const [temperature, setTemperature] = useState(String(automationConfig.fan_temp_on));
  const [humidity, setHumidity] = useState(String(automationConfig.fan_hum_on));

  const save = () => {
    const temp = Number(temperature);
    const hum = Number(humidity);
    if (!Number.isFinite(temp) || temp < 10 || temp > 50) {
      Alert.alert('Nhiệt độ không hợp lệ', 'Nhập ngưỡng từ 10 đến 50°C.');
      return;
    }
    if (!Number.isFinite(hum) || hum < 10 || hum > 90) {
      Alert.alert('Độ ẩm không hợp lệ', 'Nhập ngưỡng từ 10 đến 90%.');
      return;
    }
    saveConfig(actions, {
      auto_fan_enabled: enabled,
      fan_temp_on: temp,
      fan_hum_on: hum,
    });
  };

  return (
    <Page title="Tự động hóa quạt" subtitle="Cài ngưỡng vận hành từ cảm biến">
      <Card>
        <InfoRow label="Trạng thái quạt" value={states.fan ? 'Đang bật' : 'Đang tắt'} />
        <InfoRow label="Nhiệt độ hiện tại" value={sensor.temp == null ? '--°C' : `${sensor.temp}°C`} />
        <InfoRow label="Độ ẩm hiện tại" value={sensor.hum == null ? '--%' : `${sensor.hum}%`} />
        <ConfigSwitch
          label="Tự động bật quạt"
          detail="Bật khi nhiệt độ ≥ ngưỡng HOẶC độ ẩm ≤ ngưỡng"
          value={enabled}
          onValueChange={setEnabled}
        />
        <ConfigNumberInput label="Ngưỡng nhiệt độ" value={temperature} onChangeText={setTemperature} unit="°C" />
        <ConfigNumberInput label="Ngưỡng độ ẩm thấp" value={humidity} onChangeText={setHumidity} unit="%" />
        <Text style={styles.rowDetail}>Quạt tắt khi nhiệt độ thấp hơn ngưỡng VÀ độ ẩm cao hơn ngưỡng.</Text>
        <SaveConfigButton onPress={save} />
      </Card>
    </Page>
  );
}

export function LightSettingsScreen() {
  const bridge = useSmartHomeBridge();
  const config = bridge.automationConfig;
  return (
    <LightSettingsForm
      key={`${config.auto_light_enabled}-${config.light_threshold}-${config.light_bright_above_threshold}`}
      sensor={bridge.sensor}
      automationConfig={config}
      actions={bridge.actions}
    />
  );
}

function LightSettingsForm({ sensor, automationConfig, actions }) {
  const [enabled, setEnabled] = useState(automationConfig.auto_light_enabled);
  const [threshold, setThreshold] = useState(String(automationConfig.light_threshold));
  const [brightAbove, setBrightAbove] = useState(automationConfig.light_bright_above_threshold);

  const save = () => {
    const value = Number(threshold);
    if (!Number.isInteger(value) || value < 0 || value > 4095) {
      Alert.alert('Ngưỡng không hợp lệ', 'Nhập giá trị ADC từ 0 đến 4095.');
      return;
    }
    saveConfig(actions, {
      auto_light_enabled: enabled,
      light_threshold: value,
      light_bright_above_threshold: brightAbove,
    });
  };

  return (
    <Page title="Đèn theo ánh sáng" subtitle="Tự động hóa dựa trên cảm biến LDR">
      <Card>
        <InfoRow label="Giá trị ánh sáng hiện tại" value={String(sensor.light ?? '--')} />
        <ConfigSwitch
          label="Bật tự động hóa ánh sáng"
          detail="Ban ngày tắt tất cả đèn; ban đêm bật đèn phòng khách"
          value={enabled}
          onValueChange={setEnabled}
        />
        <ConfigNumberInput label="Ngưỡng phân biệt sáng/tối" value={threshold} onChangeText={setThreshold} unit="ADC" />
        <ConfigSwitch
          label="Giá trị ADC cao là ban ngày"
          detail="Mặc định tắt: bật nếu số ADC tăng khi rọi sáng cảm biến"
          value={brightAbove}
          onValueChange={setBrightAbove}
        />
        <SaveConfigButton onPress={save} />
      </Card>
    </Page>
  );
}

export function MembersScreen() {
  const { accounts, currentUser, actions } = useSmartHomeBridge();
  const pending = accounts.filter((account) => account.status === 'pending');
  return (
    <Page title="Thành viên" subtitle="Yêu cầu truy cập nhà thông minh">
      {currentUser?.role !== 'admin' ? (
        <Card><Text style={styles.empty}>Chỉ admin mới có thể duyệt thành viên.</Text></Card>
      ) : pending.length === 0 ? (
        <Card><Text style={styles.empty}>Không có yêu cầu đang chờ.</Text></Card>
      ) : pending.map((account) => (
        <Card key={account.uid}>
          <Text style={styles.rowTitle}>{account.name}</Text>
          <Text style={styles.rowDetail}>{account.email}</Text>
          <View style={styles.actionRow}>
            <Pressable style={styles.approveButton} onPress={() => actions.updateAccountStatus?.(account.uid, 'approved')}>
              <Text style={styles.approveText}>Cấp quyền</Text>
            </Pressable>
            <Pressable style={styles.rejectButton} onPress={() => actions.updateAccountStatus?.(account.uid, 'rejected')}>
              <Text style={styles.rejectText}>Từ chối</Text>
            </Pressable>
          </View>
        </Card>
      ))}
      <Text style={styles.note}>Danh sách và quyền truy cập được đồng bộ qua Firebase. Tài khoản chỉ được điều khiển thiết bị sau khi admin duyệt và email đã xác minh.</Text>
    </Page>
  );
}

export function NetworkScreen() {
  const { connected, deviceStatus, firebaseError } = useSmartHomeBridge();
  return (
    <Page title="Kết nối nhà" subtitle="Firebase Realtime Database và phản hồi ESP32">
      <Card>
        <InfoRow label="Ứng dụng → Firebase" value={connected ? 'Đã kết nối' : 'Mất kết nối'} />
        {firebaseError ? <InfoRow label="Lỗi Firebase" value={firebaseError} /> : null}
        <InfoRow
          label="Phản hồi ESP32"
          value={deviceStatus.updated_at_ms == null ? 'Chưa có' : 'Đã nhận'}
        />
        <InfoRow
          label="Lỗi thiết bị"
          value={deviceStatus.has_error ? deviceStatus.error_message || 'Có lỗi' : 'Không có'}
        />
      </Card>
    </Page>
  );
}

export function ProfileScreen() {
  const { currentUser } = useSmartHomeBridge();
  return (
    <Page title="Tài khoản" subtitle="Thông tin người đang đăng nhập">
      <Card>
        <InfoRow label="Họ tên" value={currentUser?.name || '--'} />
        <InfoRow label="Email" value={currentUser?.email || '--'} />
        <InfoRow label="Vai trò" value={currentUser?.role === 'admin' ? 'Quản trị viên' : 'Thành viên'} />
        <InfoRow label="Quyền truy cập" value={currentUser?.status === 'approved' ? 'Đã cấp quyền' : 'Chưa cấp quyền'} />
      </Card>
      <RowLink icon="👥" title="Quản lý thành viên" detail="Duyệt hoặc từ chối yêu cầu" onPress={() => router.push('/members')} />
    </Page>
  );
}

export function AboutScreen() {
  return (
    <Page title="Thông tin ứng dụng" subtitle="SmartHomeApp">
      <Card>
        <InfoRow label="Phiên bản" value="1.0.0" />
        <InfoRow label="Nền tảng" value="Expo / React Native" />
        <InfoRow label="Thiết bị hỗ trợ" value="ESP32 qua Firebase Realtime Database" />
      </Card>
    </Page>
  );
}

const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 40, backgroundColor: '#f4f7fb', flexGrow: 1 },
  title: { color: '#172033', fontSize: 25, fontWeight: '800', marginTop: 10 },
  subtitle: { color: '#7a8599', fontSize: 13, marginTop: 5, marginBottom: 18 },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 14, marginBottom: 10 },
  cardTitle: { color: '#344054', fontSize: 15, fontWeight: '800', marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  rowIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#eff6ff', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  emoji: { fontSize: 19 },
  rowBody: { flex: 1 },
  rowTitle: { color: '#344054', fontSize: 14, fontWeight: '700' },
  rowDetail: { color: '#98a2b3', fontSize: 11, marginTop: 4, lineHeight: 16 },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  metric: { width: '48%', backgroundColor: '#fff', borderRadius: 16, padding: 15, marginBottom: 10 },
  metricIcon: { fontSize: 22 },
  metricValue: { fontSize: 21, fontWeight: '800', marginTop: 8 },
  metricLabel: { color: '#667085', fontSize: 11, marginTop: 3 },
  infoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#e4e7ec' },
  infoLabel: { color: '#667085', fontSize: 12, flex: 1 },
  infoValue: { color: '#344054', fontSize: 12, fontWeight: '700', textAlign: 'right', flex: 1 },
  empty: { color: '#98a2b3', fontSize: 13, textAlign: 'center', paddingVertical: 14 },
  deviceRow: { flexDirection: 'row', alignItems: 'center' },
  deviceHero: { alignItems: 'center', paddingVertical: 25 },
  deviceHeroIcon: { fontSize: 52, marginBottom: 10 },
  deviceHeroStatus: { color: '#172033', fontSize: 20, fontWeight: '800' },
  actionRow: { flexDirection: 'row', marginTop: 14 },
  approveButton: { backgroundColor: '#dcfce7', paddingHorizontal: 13, paddingVertical: 9, borderRadius: 9, marginRight: 8 },
  approveText: { color: '#15803d', fontSize: 12, fontWeight: '800' },
  rejectButton: { backgroundColor: '#fee2e2', paddingHorizontal: 13, paddingVertical: 9, borderRadius: 9 },
  rejectText: { color: '#b91c1c', fontSize: 12, fontWeight: '800' },
  note: { color: '#98a2b3', fontSize: 11, lineHeight: 17, paddingHorizontal: 4, marginTop: 4 },
  configField: { paddingVertical: 9 },
  configInputWrap: { flexDirection: 'row', alignItems: 'center', marginTop: 7, borderWidth: 1, borderColor: '#d0d5dd', borderRadius: 10, backgroundColor: '#fff', paddingHorizontal: 12 },
  configInput: { flex: 1, minHeight: 44, color: '#172033', fontSize: 15 },
  configUnit: { color: '#667085', fontSize: 12 },
  configSwitch: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#e4e7ec' },
  saveConfigButton: { alignItems: 'center', justifyContent: 'center', minHeight: 46, marginTop: 14, borderRadius: 11, backgroundColor: '#2563eb' },
  saveConfigText: { color: '#fff', fontSize: 14, fontWeight: '800' },
});
