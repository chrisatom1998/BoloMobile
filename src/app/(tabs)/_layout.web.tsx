import { Tabs } from 'expo-router';
import { AudioLines, BarChart3, BookOpen, House } from 'lucide-react-native';

import { useAppState } from '@/state/app-state';
import { layout, useTheme } from '@/theme';

export { RouteErrorBoundary as ErrorBoundary } from '@/components/app-error-boundary';

export default function PrimaryTabsLayout() {
  const { duePhrases } = useAppState();
  const { colors } = useTheme();
  const dueCount = duePhrases.length;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.background },
        tabBarActiveTintColor: colors.brandText,
        tabBarInactiveTintColor: colors.muted,
        tabBarBadgeStyle: { backgroundColor: colors.brand, color: colors.white },
        tabBarLabelPosition: 'below-icon',
        // The tab label uses the same platform-sized type as the native tabs.
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        tabBarStyle: { backgroundColor: colors.paperRaised, borderTopColor: colors.line, height: layout.webTabBarHeight },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Today', tabBarIcon: ({ color, size }) => <House color={color} size={size} /> }} />
      <Tabs.Screen name="live" options={{ title: 'Asha', tabBarIcon: ({ color, size }) => <AudioLines color={color} size={size} /> }} />
      <Tabs.Screen
        name="phrases"
        options={{ title: 'Phrases', tabBarIcon: ({ color, size }) => <BookOpen color={color} size={size} />, tabBarBadge: dueCount > 9 ? '9+' : dueCount || undefined }}
      />
      <Tabs.Screen name="progress" options={{ title: 'Progress', tabBarIcon: ({ color, size }) => <BarChart3 color={color} size={size} /> }} />
    </Tabs>
  );
}
