import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import MapView, { Circle, Marker, PROVIDER_DEFAULT, PROVIDER_GOOGLE } from 'react-native-maps';
import { Button } from '../components/Button';
import { useGame, useNow } from '../GameContext';
import { distanceMeters, formatDistance, formatDuration } from '../geo';
import { colors } from '../theme';
import type { GameState } from '../types';

// iOS -> Apple Maps, Android -> Google Maps
const PROVIDER = Platform.OS === 'android' ? PROVIDER_GOOGLE : PROVIDER_DEFAULT;

export function GameScreen({ game }: { game: GameState }) {
  const { myLocation, teammates, clockOffset, banner, tag, surrender, chooseRole, endGame, backgroundEnabled, connected, locationDenied } = useGame();
  const now = useNow(clockOffset);
  const mapRef = useRef<MapView>(null);
  const [tagging, setTagging] = useState<string | null>(null);
  const [choosing, setChoosing] = useState<'hunter' | 'spectator' | null>(null);
  const [listOpen, setListOpen] = useState(true);
  const centeredOnce = useRef(false);

  const me = game.me!;
  const isHunter = me.role === 'hunter';
  const isSpectator = me.role === 'spectator';
  const isTagged = me.role === 'tagged';
  const canSeeMap = isHunter || isSpectator; // spectators watch the same map, but can't tag
  const taggedBy = me.foundByName;
  const isHost = game.hostId === me.id;
  const headstart = game.status === 'headstart';

  // Hiders from the last ping that are still hiding (some may have been infected since).
  const stillHiding = useMemo(() => new Set(game.players.filter((p) => p.role === 'hider').map((p) => p.id)), [game.players]);
  const pinged = useMemo(
    () =>
      (game.lastPing?.hiders ?? [])
        .filter((h) => stillHiding.has(h.id) && h.lat != null && h.lng != null)
        .map((h) => ({ ...h, lat: h.lat!, lng: h.lng!, dist: myLocation ? distanceMeters(myLocation, { lat: h.lat!, lng: h.lng! }) : null }))
        .sort((a, b) => (a.dist ?? Infinity) - (b.dist ?? Infinity)),
    [game.lastPing, stillHiding, myLocation],
  );
  const noSignal = (game.lastPing?.hiders ?? []).filter((h) => stillHiding.has(h.id) && h.lat == null);
  const fellowHunters = game.players.filter((p) => p.role === 'hunter' && p.id !== me.id && teammates[p.id]);

  // Center on me the first time we get a fix.
  useEffect(() => {
    if (myLocation && !centeredOnce.current) {
      centeredOnce.current = true;
      mapRef.current?.animateToRegion(
        { latitude: myLocation.lat, longitude: myLocation.lng, latitudeDelta: 0.008, longitudeDelta: 0.008 },
        600,
      );
    }
  }, [myLocation]);

  // When a new ping lands, zoom the hunter's map to show everyone.
  const lastPingAt = game.lastPing?.at;
  useEffect(() => {
    if (canSeeMap && lastPingAt) fitAll();
  }, [lastPingAt, canSeeMap]);

  function fitAll() {
    const coords = pinged.map((h) => ({ latitude: h.lat, longitude: h.lng }));
    if (myLocation) coords.push({ latitude: myLocation.lat, longitude: myLocation.lng });
    if (coords.length > 1) {
      mapRef.current?.fitToCoordinates(coords, { edgePadding: { top: 220, right: 60, bottom: 320, left: 60 }, animated: true });
    } else if (myLocation) {
      recenter();
    }
  }

  function recenter() {
    if (!myLocation) return;
    mapRef.current?.animateToRegion(
      { latitude: myLocation.lat, longitude: myLocation.lng, latitudeDelta: 0.004, longitudeDelta: 0.004 },
      400,
    );
  }

  async function doTag(id: string, name: string) {
    setTagging(id);
    try {
      await tag(id);
      Alert.alert('Got them! 🎯', `${name} is now a hunter.`);
    } catch (e) {
      Alert.alert('Not yet', (e as Error).message);
    } finally {
      setTagging(null);
    }
  }

  function confirmSurrender() {
    Alert.alert('Were you found?', 'Only press this if a hunter caught you in person. You will then choose to hunt or spectate.', [
      { text: 'Cancel', style: 'cancel' },
      { text: "Yes, I'm caught", style: 'destructive', onPress: () => surrender().catch((e) => Alert.alert('Oops', e.message)) },
    ]);
  }

  function confirmEnd() {
    Alert.alert('End the game for everyone?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'End game', style: 'destructive', onPress: () => endGame().catch((e) => Alert.alert('Oops', e.message)) },
    ]);
  }

  const timerLabel = headstart ? 'Hunt starts in' : 'Next ping in';
  const timerTarget = headstart ? game.huntStartsAt : game.nextPingAt;
  const remaining = timerTarget ? timerTarget - now : 0;
  const pingAge = game.lastPing ? now - game.lastPing.at : null;
  const roleColor = isHunter ? colors.hunter : isSpectator ? colors.muted : isTagged ? colors.warning : colors.hider;
  const roleLabel = isHunter ? '🧟 HUNTER' : isSpectator ? '👻 SPECTATOR' : isTagged ? '🎯 TAGGED' : '🫣 HIDER';

  async function choose(choice: 'hunter' | 'spectator') {
    setChoosing(choice);
    try {
      await chooseRole(choice);
    } catch (e) {
      Alert.alert('Oops', (e as Error).message);
    } finally {
      setChoosing(null);
    }
  }

  return (
    <View style={styles.flex}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        provider={PROVIDER}
        showsUserLocation
        showsMyLocationButton={false}
        showsCompass
        userInterfaceStyle="dark"
        initialRegion={
          myLocation
            ? { latitude: myLocation.lat, longitude: myLocation.lng, latitudeDelta: 0.008, longitudeDelta: 0.008 }
            : undefined
        }
      >
        {canSeeMap &&
          pinged.map((h) => (
            <React.Fragment key={h.id}>
              <Marker
                coordinate={{ latitude: h.lat, longitude: h.lng }}
                title={`🫣 ${h.name}`}
                description={`Pinged ${pingAge != null ? formatDuration(pingAge) : ''} ago${h.connected ? '' : ' · offline'}`}
                pinColor="red"
              />
              <Circle
                center={{ latitude: h.lat, longitude: h.lng }}
                radius={Math.max(h.accuracy ?? 10, 10)}
                strokeColor="rgba(255,77,109,0.8)"
                fillColor="rgba(255,77,109,0.18)"
              />
            </React.Fragment>
          ))}
        {canSeeMap &&
          fellowHunters.map((p) => (
            <Marker
              key={p.id}
              coordinate={{ latitude: teammates[p.id].lat, longitude: teammates[p.id].lng }}
              title={`🧟 ${p.name}`}
              description={isSpectator ? 'Hunter (live)' : 'Fellow hunter (live)'}
              pinColor="orange"
            />
          ))}
        {isHunter && myLocation && game.status === 'playing' && (
          <Circle
            center={{ latitude: myLocation.lat, longitude: myLocation.lng }}
            radius={game.settings.tagRadiusM}
            strokeColor="rgba(124,92,255,0.9)"
            fillColor="rgba(124,92,255,0.12)"
          />
        )}
      </MapView>

      {/* ---------- top HUD ---------- */}
      <View style={styles.hud} pointerEvents="box-none">
        <View style={styles.hudRow}>
          <View style={[styles.roleBadge, { backgroundColor: roleColor }]}>
            <Text style={styles.roleText}>{roleLabel}</Text>
          </View>
          <View style={styles.counts}>
            <Text style={[styles.countText, { color: colors.hider }]}>{game.counts.hiders} hiding</Text>
            <Text style={[styles.countText, { color: colors.hunter }]}>{game.counts.hunters} hunting</Text>
          </View>
          {isHost && (
            <Pressable onPress={confirmEnd} style={styles.endBtn} hitSlop={8}>
              <Text style={styles.endText}>End</Text>
            </Pressable>
          )}
        </View>

        <View style={styles.timerCard}>
          <Text style={styles.timerLabel}>{timerLabel}</Text>
          <Text style={[styles.timer, remaining < 10_000 && { color: colors.warning }]}>{formatDuration(remaining)}</Text>
          {!headstart && pingAge != null && <Text style={styles.timerSub}>Last ping {formatDuration(pingAge)} ago</Text>}
        </View>

        {banner && (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>{banner}</Text>
          </View>
        )}
        {!connected && <Text style={styles.warnPill}>Reconnecting to server…</Text>}
        {locationDenied && <Text style={styles.warnPill}>Location is off — enable it in Settings to play</Text>}
        {!locationDenied && !backgroundEnabled && (
          <Text style={styles.warnPill}>Keep the app open — allow "Always" location to play with the screen off</Text>
        )}
      </View>

      {/* ---------- map buttons ---------- */}
      <View style={styles.mapButtons}>
        {canSeeMap && pinged.length > 0 && (
          <Pressable style={styles.mapBtn} onPress={fitAll}>
            <Text style={styles.mapBtnText}>👥</Text>
          </Pressable>
        )}
        <Pressable style={styles.mapBtn} onPress={recenter}>
          <Text style={styles.mapBtnText}>📍</Text>
        </Pressable>
      </View>

      {/* ---------- bottom panel ---------- */}
      <View style={styles.panel}>
        {isTagged ? (
          <Text style={styles.panelText}>You got tagged! Choose whether to hunt or spectate.</Text>
        ) : canSeeMap ? (
          headstart ? (
            <Text style={styles.panelText}>
              The hiders are hiding. At the end of the head start you'll get their exact locations, then a fresh ping every{' '}
              {formatDuration(game.settings.pingIntervalSec * 1000)}.
            </Text>
          ) : (
            <>
              <Pressable onPress={() => setListOpen((o) => !o)} style={styles.panelHeader}>
                <Text style={styles.panelTitle}>Hiders ({game.counts.hiders})</Text>
                <Text style={styles.panelToggle}>{listOpen ? '▾' : '▴'}</Text>
              </Pressable>
              {listOpen && (
                <ScrollView style={{ maxHeight: 220 }}>
                  {pinged.map((h) => {
                    const close = h.dist != null && h.dist <= game.settings.tagRadiusM * 3;
                    return (
                      <View key={h.id} style={styles.hiderRow}>
                        <Pressable
                          style={{ flex: 1 }}
                          onPress={() =>
                            mapRef.current?.animateToRegion(
                              { latitude: h.lat, longitude: h.lng, latitudeDelta: 0.002, longitudeDelta: 0.002 },
                              400,
                            )
                          }
                        >
                          <Text style={styles.hiderName}>{h.name}</Text>
                          <Text style={styles.hiderSub}>
                            {h.dist != null ? `${formatDistance(h.dist)} from you at last ping` : 'distance unknown'}
                            {h.connected ? '' : ' · offline'}
                          </Text>
                        </Pressable>
                        {isHunter && (
                          <Button
                            small
                            title="Tag"
                            color={close ? colors.hunter : colors.cardBorder}
                            loading={tagging === h.id}
                            onPress={() => doTag(h.id, h.name)}
                          />
                        )}
                      </View>
                    );
                  })}
                  {noSignal.map((h) => (
                    <View key={h.id} style={styles.hiderRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.hiderName}>{h.name}</Text>
                        <Text style={styles.hiderSub}>No GPS signal at last ping</Text>
                      </View>
                    </View>
                  ))}
                  <Text style={styles.tip}>
                    {isHunter
                      ? `Find them in real life, get within ${game.settings.tagRadiusM} m and press Tag. Their live GPS is checked.`
                      : "You're spectating: watch the pings and the hunters, but you can't tag anyone."}
                  </Text>
                </ScrollView>
              )}
            </>
          )
        ) : (
          <>
            <Text style={styles.panelText}>
              {headstart
                ? 'Go hide! Hunters can\'t see anything yet.'
                : `Every ${formatDuration(game.settings.pingIntervalSec * 1000)} the hunters see your exact location. Keep moving!`}
            </Text>
            <Button title="I've been caught" color={colors.hunter} variant="outline" onPress={confirmSurrender} />
          </>
        )}
        {game.events.length > 0 && (
          <Text style={styles.event} numberOfLines={2}>
            {game.events[game.events.length - 1].text}
          </Text>
        )}
      </View>

      {/* ---------- tagged: become hunter or spectator? ---------- */}
      <Modal visible={isTagged} transparent animationType="fade" statusBarTranslucent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalEmoji}>🎯</Text>
            <Text style={styles.modalTitle}>You got tagged, become spectator/hunter?</Text>
            <Text style={styles.modalBody}>
              {taggedBy ? `${taggedBy} tagged you. ` : ''}Yes: join the hunters and help find everyone else.{'\n'}No: become a
              spectator and watch the rest of the game.
            </Text>
            <View style={styles.modalButtons}>
              <Button
                title="No"
                variant="outline"
                color={colors.muted}
                style={{ flex: 1 }}
                loading={choosing === 'spectator'}
                disabled={!!choosing}
                onPress={() => choose('spectator')}
              />
              <Button
                title="Yes"
                color={colors.hunter}
                style={{ flex: 1 }}
                loading={choosing === 'hunter'}
                disabled={!!choosing}
                onPress={() => choose('hunter')}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const glass = { backgroundColor: 'rgba(11,16,32,0.88)', borderColor: colors.cardBorder, borderWidth: 1 } as const;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hud: { position: 'absolute', top: 54, left: 12, right: 12, gap: 8 },
  hudRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  roleBadge: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 },
  roleText: { color: '#fff', fontWeight: '900', fontSize: 14, letterSpacing: 1 },
  counts: { ...glass, flex: 1, flexDirection: 'row', justifyContent: 'space-around', borderRadius: 12, paddingVertical: 8 },
  countText: { fontWeight: '800', fontSize: 13 },
  endBtn: { ...glass, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  endText: { color: colors.muted, fontWeight: '700' },
  timerCard: { ...glass, borderRadius: 16, paddingVertical: 10, alignItems: 'center' },
  timerLabel: { color: colors.muted, fontSize: 12, fontWeight: '700', letterSpacing: 2, textTransform: 'uppercase' },
  timer: { color: colors.text, fontSize: 40, fontWeight: '900', fontVariant: ['tabular-nums'] },
  timerSub: { color: colors.muted, fontSize: 12 },
  banner: { backgroundColor: colors.accent, borderRadius: 12, padding: 12 },
  bannerText: { color: '#fff', fontWeight: '800', textAlign: 'center' },
  warnPill: { ...glass, color: colors.warning, borderRadius: 10, padding: 8, textAlign: 'center', fontSize: 12, overflow: 'hidden' },
  mapButtons: { position: 'absolute', right: 12, bottom: 300, gap: 10 },
  mapBtn: { ...glass, width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  mapBtnText: { fontSize: 20 },
  panel: { ...glass, position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 16, paddingBottom: 34, gap: 10 },
  panelHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  panelTitle: { color: colors.text, fontWeight: '800', fontSize: 17 },
  panelToggle: { color: colors.muted, fontSize: 18 },
  panelText: { color: colors.text, fontSize: 15, lineHeight: 21 },
  hiderRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, gap: 10, borderBottomColor: colors.cardBorder, borderBottomWidth: StyleSheet.hairlineWidth },
  hiderName: { color: colors.text, fontWeight: '700', fontSize: 16 },
  hiderSub: { color: colors.muted, fontSize: 12 },
  tip: { color: colors.muted, fontSize: 12, marginTop: 8 },
  event: { color: colors.muted, fontSize: 12, fontStyle: 'italic' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  modalCard: { ...glass, backgroundColor: colors.card, borderRadius: 22, padding: 22, width: '100%', maxWidth: 400, gap: 12, alignItems: 'center' },
  modalEmoji: { fontSize: 52 },
  modalTitle: { color: colors.text, fontSize: 22, fontWeight: '900', textAlign: 'center' },
  modalBody: { color: colors.muted, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  modalButtons: { flexDirection: 'row', gap: 12, alignSelf: 'stretch', marginTop: 6 },
});
