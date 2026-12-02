import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { GameProvider, useGame } from './src/GameContext';
import { HomeScreen } from './src/screens/HomeScreen';
import { LobbyScreen } from './src/screens/LobbyScreen';
import { GameScreen } from './src/screens/GameScreen';
import { ResultsScreen } from './src/screens/ResultsScreen';
import { colors } from './src/theme';

function Router() {
  const { ready, game } = useGame();
  if (!ready) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }
  if (!game || !game.me) return <HomeScreen />;
  switch (game.status) {
    case 'lobby':
      return <LobbyScreen game={game} />;
    case 'headstart':
    case 'playing':
      return <GameScreen game={game} />;
    case 'ended':
      return <ResultsScreen game={game} />;
  }
}

export default function App() {
  return (
    <GameProvider>
      <View style={styles.root}>
        <StatusBar style="light" />
        <Router />
      </View>
    </GameProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
});
