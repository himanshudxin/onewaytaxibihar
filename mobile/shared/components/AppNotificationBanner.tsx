import React, { useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Animated } from 'react-native';
import { Bell, CheckCircle2, AlertTriangle, ShieldAlert, X, Zap } from 'lucide-react-native';
import { useTheme } from '../theme/ThemeContext';

export type BannerVariant = 'dispatch' | 'success' | 'warning' | 'danger' | 'info';

export interface AppNotificationBannerProps {
  visible: boolean;
  variant?: BannerVariant;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss?: () => void;
}

export const AppNotificationBanner: React.FC<AppNotificationBannerProps> = ({
  visible,
  variant = 'info',
  title,
  message,
  actionLabel,
  onAction,
  onDismiss,
}) => {
  const { colors, isDark } = useTheme();
  const slideY = useRef(new Animated.Value(-24)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.spring(slideY, { toValue: 0, useNativeDriver: true, tension: 80, friction: 10 }),
        Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }),
      ]).start();
    } else {
      slideY.setValue(-24);
      opacity.setValue(0);
    }
  }, [visible, slideY, opacity]);

  if (!visible) return null;

  const palette = {
    dispatch: { accent: '#10B981', bg: isDark ? 'rgba(16,185,129,0.14)' : '#ECFDF5', Icon: Zap },
    success: { accent: '#059669', bg: isDark ? 'rgba(5,150,105,0.14)' : '#ECFDF5', Icon: CheckCircle2 },
    warning: { accent: '#D97706', bg: isDark ? 'rgba(217,119,6,0.14)' : '#FFFBEB', Icon: AlertTriangle },
    danger: { accent: '#DC2626', bg: isDark ? 'rgba(220,38,38,0.14)' : '#FEF2F2', Icon: ShieldAlert },
    info: { accent: '#0284C7', bg: isDark ? 'rgba(2,132,199,0.14)' : '#F0F9FF', Icon: Bell },
  }[variant];

  const IconComp = palette.Icon;

  return (
    <Animated.View
      style={[
        styles.container,
        {
          backgroundColor: isDark ? '#141923' : '#FFFFFF',
          borderColor: isDark ? 'rgba(255,255,255,0.1)' : '#E2E8F0',
          borderLeftColor: palette.accent,
          transform: [{ translateY: slideY }],
          opacity,
        },
      ]}
    >
      <View style={[styles.iconWrap, { backgroundColor: palette.bg }]}>
        <IconComp size={18} color={palette.accent} />
      </View>

      <View style={styles.textWrap}>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
          {title}
        </Text>
        <Text style={[styles.message, { color: colors.textSecondary }]} numberOfLines={2}>
          {message}
        </Text>
      </View>

      {actionLabel && onAction ? (
        <TouchableOpacity
          onPress={onAction}
          style={[styles.actionBtn, { backgroundColor: palette.accent }]}
          activeOpacity={0.85}
        >
          <Text style={styles.actionText}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}

      {onDismiss ? (
        <TouchableOpacity onPress={onDismiss} style={styles.closeBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <X size={16} color={colors.textMuted} />
        </TouchableOpacity>
      ) : null}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderLeftWidth: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  textWrap: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  message: {
    fontSize: 11.5,
    fontWeight: '500',
    lineHeight: 15,
  },
  actionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  actionText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '800',
  },
  closeBtn: {
    padding: 4,
  },
});
