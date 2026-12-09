import React from 'react';
import { Redirect, Stack, useSegments } from 'expo-router';
import { useSmartHomeBridge } from '../smart-home-bridge';

export default function RootLayout() {
  const segments = useSegments();
  const { currentUser } = useSmartHomeBridge();
  const isLoginRoute = segments.length === 0 || segments[0] === 'index';

  if (!isLoginRoute && currentUser?.status !== 'approved') {
    return <Redirect href="/" />;
  }

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: '#f4f7fb' },
        headerTintColor: '#172033',
        headerTitleStyle: { fontWeight: '700' },
        contentStyle: { backgroundColor: '#f4f7fb' },
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="environment" options={{ title: 'Môi trường' }} />
      <Stack.Screen name="rooms" options={{ title: 'Các phòng' }} />
      <Stack.Screen name="room/[name]" options={{ title: 'Chi tiết phòng' }} />
      <Stack.Screen name="device/[key]" options={{ title: 'Thiết bị' }} />
      <Stack.Screen name="automations" options={{ title: 'Tự động hóa' }} />
      <Stack.Screen name="automation/[id]" options={{ title: 'Chi tiết tự động hóa' }} />
      <Stack.Screen name="activity" options={{ title: 'Lịch sử hoạt động' }} />
      <Stack.Screen name="settings/alerts" options={{ title: 'Cảnh báo an toàn' }} />
      <Stack.Screen name="settings/fan" options={{ title: 'Tự động hóa quạt' }} />
      <Stack.Screen name="settings/light" options={{ title: 'Đèn theo ánh sáng' }} />
      <Stack.Screen name="members" options={{ title: 'Thành viên' }} />
      <Stack.Screen name="network" options={{ title: 'Kết nối nhà' }} />
      <Stack.Screen name="profile" options={{ title: 'Tài khoản' }} />
      <Stack.Screen name="about" options={{ title: 'Thông tin ứng dụng' }} />
    </Stack>
  );
}
