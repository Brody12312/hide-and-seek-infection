import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, ViewStyle } from 'react-native';
import { colors } from '../theme';

interface Props {
  title: string;
  onPress: () => void;
  color?: string;
  variant?: 'solid' | 'outline';
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
  small?: boolean;
}

export function Button({ title, onPress, color = colors.accent, variant = 'solid', disabled, loading, style, small }: Props) {
  const solid = variant === 'solid';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.base,
        small && styles.small,
        solid ? { backgroundColor: color } : { borderColor: color, borderWidth: 2 },
        (disabled || loading) && { opacity: 0.4 },
        pressed && { opacity: 0.75, transform: [{ scale: 0.98 }] },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={solid ? '#fff' : color} />
      ) : (
        <Text style={[styles.text, small && styles.smallText, { color: solid ? '#fff' : color }]}>{title}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { paddingVertical: 15, paddingHorizontal: 20, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  small: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 10 },
  text: { fontSize: 17, fontWeight: '700' },
  smallText: { fontSize: 14 },
});
