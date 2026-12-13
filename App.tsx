import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { DarkTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { SessionProvider, useSession } from './src/state/SessionContext';
import { WatchHistoryProvider } from './src/state/WatchHistoryContext';
import { MainTabParamList, RootStackParamList } from './src/navigation/types';
import { BrowseScreen } from './src/screens/BrowseScreen';
import { ContinueWatchingScreen } from './src/screens/ContinueWatchingScreen';
import { ExploreScreen } from './src/screens/ExploreScreen';
import { DetailsScreen } from './src/screens/DetailsScreen';
import { TrayDetailsScreen } from './src/screens/TrayDetailsScreen';
import { WatchScreen } from './src/screens/WatchScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { BackgroundSessionWebView } from './src/components/BackgroundSessionWebView';
import { theme } from './src/theme';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<MainTabParamList>();

const ShowsTab = () => <BrowseScreen tabTitle="TV Shows" endpointType="shows" />;
const MoviesTab = () => <BrowseScreen tabTitle="Movies" endpointType="movies" />;
const SportsTab = () => <BrowseScreen tabTitle="Sports" endpointType="sports" />;

const navTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: theme.bg,
    card: theme.surface,
    text: theme.text,
    border: theme.border,
    primary: theme.primary,
  },
};

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarStyle: {
          backgroundColor: theme.surface,
          borderTopColor: theme.border,
          height: 60,
          paddingBottom: 6,
          paddingTop: 4,
        },
        tabBarActiveTintColor: theme.accent,
        tabBarInactiveTintColor: theme.textDim,
        tabBarIcon: ({ color, size, focused }) => {
          let name: keyof typeof Ionicons.glyphMap = 'home-outline';
          if (route.name === 'Home') name = focused ? 'home' : 'home-outline';
          else if (route.name === 'Explore') name = focused ? 'search' : 'search-outline';
          else if (route.name === 'Shows') name = focused ? 'tv' : 'tv-outline';
          else if (route.name === 'Movies') name = focused ? 'film' : 'film-outline';
          else if (route.name === 'Sports') name = focused ? 'trophy' : 'trophy-outline';
          else if (route.name === 'Settings')
            name = focused ? 'person-circle' : 'person-circle-outline';
          return <Ionicons name={name} size={size} color={color} />;
        },
      })}
    >
      <Tab.Screen name="Home" component={ContinueWatchingScreen} />
      <Tab.Screen name="Explore" component={ExploreScreen} options={{ title: 'Search' }} />
      <Tab.Screen name="Shows" component={ShowsTab} options={{ title: 'TV' }} />
      <Tab.Screen name="Movies" component={MoviesTab} />
      <Tab.Screen name="Sports" component={SportsTab} />
      <Tab.Screen name="Settings" component={SettingsScreen} options={{ title: 'My Space' }} />
    </Tab.Navigator>
  );
}

function RootNavigator() {
  const {
    ready,
    domainConfigured,
    config,
    bgSyncNonce,
    setBgSyncing,
    setSessionSnapshot,
  } = useSession();

  if (!ready) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.bg,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <ActivityIndicator size="large" color={theme.accent} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <NavigationContainer theme={navTheme}>
        <StatusBar style="light" />
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          {!domainConfigured ? (
            <Stack.Screen name="MainTabs" component={SettingsScreen} />
          ) : (
            <>
              <Stack.Screen name="MainTabs" component={MainTabs} />
              <Stack.Screen name="Details" component={DetailsScreen} />
              <Stack.Screen name="TrayDetails" component={TrayDetailsScreen} />
              <Stack.Screen name="Watch" component={WatchScreen} />
              <Stack.Screen name="Login" component={LoginScreen} />
            </>
          )}
        </Stack.Navigator>
      </NavigationContainer>

      {domainConfigured ? (
        <BackgroundSessionWebView
          syncNonce={bgSyncNonce}
          domain={config.domain}
          onCaptured={setSessionSnapshot}
          onSyncStateChange={setBgSyncing}
        />
      ) : null}
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <WatchHistoryProvider>
        <SessionProvider>
          <RootNavigator />
        </SessionProvider>
      </WatchHistoryProvider>
    </SafeAreaProvider>
  );
}
