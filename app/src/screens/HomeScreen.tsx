import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from '../components/Button';
import { useGame } from '../GameContext';
import { colors } from '../theme';

export function HomeScreen() {
  const { createGame, joinGame, savedName, connected } = useGame();
  const [name, setName] = useState(savedName);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);

  useEffect(() => {
    if (savedName && !name) setName(savedName);
  }, [savedName]);

  const run = async (kind: 'create' | 'join') => {
    if (!name.trim()) return Alert.alert('Enter your name first');
    if (kind === 'join' && !/^\d{6}$/.test(code)) return Alert.alert('Game codes are 6 digits');
    setBusy(kind);
    try {
      if (kind === 'create') await createGame(name.trim());
      else await joinGame(code, name.trim());
    } catch (e) {
      Alert.alert('Oops', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Text style={styles.logo}>🧟</Text>
        <Text style={styles.title}>Hide & Seek</Text>
        <Text style={styles.subtitle}>INFECTION</Text>
        <Text style={styles.blurb}>
          Hunters get every hider's exact location at each ping. Get tagged and you become a hunter. Last one hiding wins.
        </Text>

        <View style={styles.card}>
          <Text style={styles.label}>Your name</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder="e.g. Sam"
            placeholderTextColor={colors.muted}
            maxLength={20}
            autoCorrect={false}
          />
        </View>

        <View style={styles.card}>
          <Button title="Create a game" onPress={() => run('create')} loading={busy === 'create'} disabled={!connected} />
          <View style={styles.divider}>
            <View style={styles.line} />
            <Text style={styles.or}>or join with a code</Text>
            <View style={styles.line} />
          </View>
          <TextInput
            style={[styles.input, styles.codeInput]}
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
            placeholderTextColor={colors.cardBorder}
            keyboardType="number-pad"
            maxLength={6}
          />
          <Button
            title="Join game"
            variant="outline"
            onPress={() => run('join')}
            loading={busy === 'join'}
            disabled={!connected || code.length !== 6}
          />
        </View>

        {!connected && (
          <Text style={styles.offline}>
            Connecting to server…{'\n'}
            <Text style={styles.offlineHint}>A free server can take up to a minute to wake up.</Text>
          </Text>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, paddingTop: 70, gap: 16 },
  logo: { fontSize: 64, textAlign: 'center' },
  title: { color: colors.text, fontSize: 36, fontWeight: '900', textAlign: 'center' },
  subtitle: { color: colors.hunter, fontSize: 16, fontWeight: '800', letterSpacing: 8, textAlign: 'center', marginTop: -10 },
  blurb: { color: colors.muted, textAlign: 'center', fontSize: 14, lineHeight: 20, marginBottom: 8 },
  card: { backgroundColor: colors.card, borderRadius: 18, padding: 16, gap: 12, borderWidth: 1, borderColor: colors.cardBorder },
  label: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  input: { backgroundColor: colors.bg, color: colors.text, borderRadius: 12, padding: 14, fontSize: 17 },
  codeInput: { fontSize: 32, letterSpacing: 10, textAlign: 'center', fontWeight: '800' },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 4 },
  line: { flex: 1, height: 1, backgroundColor: colors.cardBorder },
  or: { color: colors.muted, fontSize: 12 },
  offline: { color: colors.warning, textAlign: 'center' },
  offlineHint: { color: colors.muted, fontSize: 12 },
});
