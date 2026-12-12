import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  PanResponder,
  ActivityIndicator,
} from 'react-native';
import { ChevronRight } from 'lucide-react-native';

export interface SwipeConfirmSliderProps {
  label: string;
  onConfirm: () => void | Promise<void>;
  trackColor?: string;
  thumbColor?: string;
  borderColor?: string;
  textColor?: string;
  disabled?: boolean;
}

export const SwipeConfirmSlider: React.FC<SwipeConfirmSliderProps> = ({
  label,
  onConfirm,
  trackColor = '#0F172A',
  thumbColor = '#059669',
  borderColor = '#10B981',
  textColor = '#34D399',
  disabled = false,
}) => {
  const [containerWidth, setContainerWidth] = useState(280);
  const [isProcessing, setIsProcessing] = useState(false);
  const panX = useRef(new Animated.Value(0)).current;
  const maxTravelRef = useRef(210);

  const THUMB_SIZE = 48;
  const PADDING = 4;

  const panResponder = React.useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !disabled && !isProcessing,
        onMoveShouldSetPanResponder: () => !disabled && !isProcessing,
        onPanResponderMove: (_, gestureState) => {
          const max = Math.max(40, maxTravelRef.current);
          const dx = Math.min(max, Math.max(0, gestureState.dx));
          panX.setValue(dx);
        },
        onPanResponderRelease: async (_, gestureState) => {
          const max = Math.max(40, maxTravelRef.current);
          if (gestureState.dx >= max * 0.72) {
            setIsProcessing(true);
            Animated.timing(panX, {
              toValue: max,
              duration: 120,
              useNativeDriver: false,
            }).start(async () => {
              try {
                await onConfirm();
              } finally {
                setIsProcessing(false);
                Animated.spring(panX, {
                  toValue: 0,
                  useNativeDriver: false,
                }).start();
              }
            });
          } else {
            Animated.spring(panX, {
              toValue: 0,
              useNativeDriver: false,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(panX, {
            toValue: 0,
            useNativeDriver: false,
          }).start();
        },
      }),
    [disabled, isProcessing, onConfirm, panX]
  );

  return (
    <View
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        setContainerWidth(w);
        maxTravelRef.current = Math.max(40, w - THUMB_SIZE - PADDING * 2);
      }}
      style={[
        styles.track,
        {
          backgroundColor: trackColor,
          borderColor: borderColor,
          opacity: disabled ? 0.55 : 1,
        },
      ]}
    >
      <Text style={[styles.labelText, { color: textColor }]} numberOfLines={1}>
        {isProcessing ? 'Confirming...' : label}
      </Text>

      <Animated.View
        {...panResponder.panHandlers}
        style={[
          styles.thumb,
          {
            backgroundColor: thumbColor,
            width: THUMB_SIZE,
            height: THUMB_SIZE,
            transform: [{ translateX: panX }],
          },
        ]}
      >
        {isProcessing ? (
          <ActivityIndicator size="small" color="#FFFFFF" />
        ) : (
          <ChevronRight size={24} color="#FFFFFF" />
        )}
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  track: {
    height: 56,
    borderRadius: 28,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 4,
    overflow: 'hidden',
    position: 'relative',
    width: '100%',
  },
  thumb: {
    position: 'absolute',
    left: 4,
    top: 2,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 6,
  },
  labelText: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    paddingLeft: 32,
  },
});
