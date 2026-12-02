import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button } from '../components/Button';
import { useGame } from '../GameContext';
import { formatDuration } from '../geo';
import { colors } from '../theme';
import type { GameState } from '../types';

export function ResultsScreen({ game }: { game: GameState }) {
  const { backToLobby, leaveGame } = useGame();
  const r = game.results;
  const isHost = game.me?.id === game.hostId;
  const survivors = r?.survivors ?? [];

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.emoji}>{survivors.length ? '🏆' : '🧟'}</Text>
      <Text style={styles.title}>Game over</Text>
      {r && <Text style={styles.sub}>Played for {formatDuration(r.durationMs)}</Text>}

      {survivors.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Never found</Text>
          {survivors.map((s) => (
            <Text key={s.id} style={[styles.big, { color: colors.hider }]}>
              🫣 {s.name}
            </Text>
          ))}
        </View>
      ) : (
        r?.lastHider && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Best hider</Text>
            <Text style={[styles.big, { color: colors.hider }]}>🏆 {r.lastHider.name}</Text>
            <Text style={styles.muted}>Lasted {formatDuration(r.lastHider.survivedMs)} after the hunt began</Text>
          </View>
        )
      )}

      {r && r.ranking.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Hiders (longest survival first)</Text>
          {r.ranking.map((p, i) => (
            <View key={p.id} style={styles.row}>
              <Text style={styles.rank}>{i + 1}</Text>
              <Text style={styles.name}>{p.name}</Text>
              <Text style={styles.muted}>
                {formatDuration(p.survivedMs)}
                {p.foundBy ? ` · by ${p.foundBy}` : ''}
              </Text>
            </View>
          ))}
        </View>
      )}

      {r && r.topHunters.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Top hunters</Text>
          {r.topHunters.map((h) => (
            <View key={h.id} style={styles.row}>
              <Text style={styles.name}>🧟 {h.name}</Text>
              <Text style={[styles.muted, { color: colors.hunter }]}>
                {h.tags} tag{h.tags === 1 ? '' : 's'}
              </Text>
            </View>
          ))}
        </View>
      )}

      {isHost ? (
        <Button title="Play again (same code)" onPress={() => backToLobby()} />
      ) : (
        <Text style={styles.muted}>The host can start a new round with the same code.</Text>
      )}
      <Button title="Leave" variant="outline" color={colors.muted} onPress={() => leaveGame()} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, paddingTop: 70, gap: 14, paddingBottom: 48 },
  emoji: { fontSize: 64, textAlign: 'center' },
  title: { color: colors.text, fontSize: 34, fontWeight: '900', textAlign: 'center' },
  sub: { color: colors.muted, textAlign: 'center' },
  card: { backgroundColor: colors.card, borderRadius: 18, padding: 16, gap: 6, borderWidth: 1, borderColor: colors.cardBorder },
  cardTitle: { color: colors.muted, fontWeight: '700', fontSize: 13, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 4 },
  big: { fontSize: 24, fontWeight: '900' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  rank: { color: colors.muted, width: 20, fontWeight: '800' },
  name: { color: colors.text, fontSize: 16, flex: 1, fontWeight: '600' },
  muted: { color: colors.muted, fontSize: 13, textAlign: 'center' },
});
