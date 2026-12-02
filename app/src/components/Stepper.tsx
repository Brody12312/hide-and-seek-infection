import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

interface Props {
  label: string;
  value: number;
  display: string;
  step: number;
  min: number;
  max: number;
  editable: boolean;
  onChange: (v: number) => void;
}

export function Stepper({ label, value, display, step, min, max, editable, onChange }: Props) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.controls}>
        {editable && (
          <Pressable style={styles.btn} onPress={() => onChange(Math.max(min, value - step))} hitSlop={8}>
            <Text style={styles.btnText}>−</Text>
          </Pressable>
        )}
        <Text style={styles.value}>{display}</Text>
        {editable && (
          <Pressable style={styles.btn} onPress={() => onChange(Math.min(max, value + step))} hitSlop={8}>
            <Text style={styles.btnText}>+</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 },
  label: { color: colors.text, fontSize: 15, flex: 1 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  btn: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.cardBorder, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: colors.text, fontSize: 20, fontWeight: '700', marginTop: -2 },
  value: { color: colors.text, fontSize: 15, fontWeight: '700', minWidth: 64, textAlign: 'center' },
});
