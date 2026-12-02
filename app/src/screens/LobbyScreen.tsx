import React, { useState } from 'react';
import { Alert, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { Button } from '../components/Button';
import { Stepper } from '../components/Stepper';
import { useGame } from '../GameContext';
import { formatDuration } from '../geo';
import { colors } from '../theme';
import type { GameState, Settings } from '../types';

export function LobbyScreen({ game }: { game: GameState }) {
  const { startGame, leaveGame, updateSettings, locationDenied } = useGame();
  const [starting, setStarting] = useState(false);
  const isHost = game.me?.id === game.hostId;
  const s = game.settings;
  const n = game.counts.total;

  const change = (patch: Partial<Settings>) => updateSettings(patch).catch((e) => Alert.alert('Oops', e.message));

  const start = async () => {
    setStarting(true);
    try {
      await startGame();
    } catch (e) {
      Alert.alert('Cannot start', (e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const leave = () =>
    Alert.alert('Leave game?', undefined, [
      { text: 'Stay', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: () => leaveGame() },
    ]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.small}>GAME CODE</Text>
      <Text style={styles.code} selectable>
        {game.code.slice(0, 3)} {game.code.slice(3)}
      </Text>
      <Button
        title="Share code"
        variant="outline"
        small
        style={{ alignSelf: 'center' }}
        onPress={() => Share.share({ message: `Join my Hide & Seek game! Code: ${game.code}` })}
      />

      <View style={styles.summary}>
        <View style={styles.stat}>
          <Text style={styles.statNum}>{n}</Text>
          <Text style={styles.statLabel}>players</Text>
        </View>
        <View style={styles.stat}>
          <Text style={[styles.statNum, { color: colors.hunter }]}>{game.expectedHunters}</Text>
          <Text style={styles.statLabel}>hunter{game.expectedHunters === 1 ? '' : 's'}</Text>
        </View>
        <View style={styles.stat}>
          <Text style={[styles.statNum, { color: colors.hider }]}>{Math.max(0, n - game.expectedHunters)}</Text>
          <Text style={styles.statLabel}>hiders</Text>
        </View>
      </View>
      <Text style={styles.hint}>1 hunter for every 10 players. Hunters are picked at random when the game starts.</Text>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Players</Text>
        {game.players.map((p) => (
          <View key={p.id} style={styles.playerRow}>
            <View style={[styles.dot, { backgroundColor: p.connected ? colors.hider : colors.muted }]} />
            <Text style={styles.playerName}>
              {p.name}
              {p.id === game.me?.id ? ' (you)' : ''}
            </Text>
            {p.isHost && <Text style={styles.host}>👑 host</Text>}
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Rules {isHost ? '' : '(set by host)'}</Text>
        <Stepper
          label="Head start for hiders"
          value={s.headStartSec}
          display={s.headStartSec ? formatDuration(s.headStartSec * 1000) : 'None'}
          step={30}
          min={0}
          max={1800}
          editable={isHost}
          onChange={(v) => change({ headStartSec: v })}
        />
        <Stepper
          label="Ping hiders every"
          value={s.pingIntervalSec}
          display={formatDuration(s.pingIntervalSec * 1000)}
          step={s.pingIntervalSec >= 120 ? 60 : s.pingIntervalSec > 30 ? 15 : 10}
          min={10}
          max={900}
          editable={isHost}
          onChange={(v) => change({ pingIntervalSec: v })}
        />
        <Stepper
          label="Tag distance"
          value={s.tagRadiusM}
          display={`${s.tagRadiusM} m`}
          step={5}
          min={5}
          max={100}
          editable={isHost}
          onChange={(v) => change({ tagRadiusM: v })}
        />
      </View>

      {locationDenied && (
        <Text style={styles.warn}>⚠️ Location permission is off. You need it to play — enable it in Settings.</Text>
      )}

      {isHost ? (
        <Button title={n < 2 ? 'Waiting for players…' : `Start game (${n} players)`} color={colors.hunter} onPress={start} loading={starting} disabled={n < 2} />
      ) : (
        <Text style={styles.waiting}>Waiting for the host to start…</Text>
      )}
      <Button title="Leave" variant="outline" color={colors.muted} onPress={leave} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, paddingTop: 64, gap: 14, paddingBottom: 48 },
  small: { color: colors.muted, textAlign: 'center', letterSpacing: 3, fontWeight: '700', fontSize: 12 },
  code: { color: colors.text, fontSize: 52, fontWeight: '900', textAlign: 'center', letterSpacing: 6 },
  summary: { flexDirection: 'row', justifyContent: 'space-around', backgroundColor: colors.card, borderRadius: 18, paddingVertical: 14, marginTop: 6 },
  stat: { alignItems: 'center' },
  statNum: { color: colors.text, fontSize: 30, fontWeight: '900' },
  statLabel: { color: colors.muted, fontSize: 12 },
  hint: { color: colors.muted, fontSize: 12, textAlign: 'center' },
  card: { backgroundColor: colors.card, borderRadius: 18, padding: 16, borderWidth: 1, borderColor: colors.cardBorder },
  cardTitle: { color: colors.text, fontWeight: '800', fontSize: 16, marginBottom: 8 },
  playerRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 7, gap: 10 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  playerName: { color: colors.text, fontSize: 16, flex: 1 },
  host: { color: colors.warning, fontSize: 13 },
  warn: { color: colors.warning, textAlign: 'center' },
  waiting: { color: colors.muted, textAlign: 'center', fontSize: 15, paddingVertical: 12 },
});
