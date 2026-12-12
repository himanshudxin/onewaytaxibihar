import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
  BackHandler,
  ToastAndroid,
  Linking,
  Platform,
  Animated,
  Dimensions
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { WebView } from 'react-native-webview';
import * as Location from 'expo-location';
import { StorageService } from '../services/storage';

const NativeWebView = WebView as unknown as React.ComponentType<any>;
const { width: SCREEN_WIDTH } = Dimensions.get('window');

export interface RNCWebViewWrapperProps {
  initialUrl: string;
  role?: 'driver' | 'passenger' | 'admin';
  authTokenKey?: string;
  onMessageReceived?: (type: string, data: any) => void;
  enableBackgroundGps?: boolean;
}

export const RNCWebViewWrapper: React.FC<RNCWebViewWrapperProps> = ({
  initialUrl,
  role = 'driver',
  authTokenKey = 'otb_auth_token',
  onMessageReceived,
  enableBackgroundGps = true,
}) => {
  const webViewRef = useRef<any>(null);
  const [canGoBack, setCanGoBack] = useState<boolean>(false);
  const [lastBackPress, setLastBackPress] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [hasError, setHasError] = useState<boolean>(false);
  const [savedToken, setSavedToken] = useState<string | null>(null);
  const [isTripActive, setIsTripActive] = useState<boolean>(false);

  // Skeleton shimmer animation
  const shimmerAnim = useRef(new Animated.Value(0.3)).current;

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(shimmerAnim, {
          toValue: 0.85,
          duration: 900,
          useNativeDriver: true,
        }),
        Animated.timing(shimmerAnim, {
          toValue: 0.3,
          duration: 900,
          useNativeDriver: true,
        }),
      ])
    ).start();
  }, [shimmerAnim]);

  // Load saved token from native storage
  useEffect(() => {
    (async () => {
      try {
        const token = await StorageService.getItem(authTokenKey);
        if (token) setSavedToken(token);
      } catch (e) {
        // Safe fallback
      }
    })();
  }, [authTokenKey]);

  // Android Hardware Back Button Handling
  useEffect(() => {
    if (Platform.OS !== 'android') return;

    const onBackPress = () => {
      if (canGoBack && webViewRef.current) {
        webViewRef.current.goBack();
        return true;
      }

      // Root screen double-tap exit pattern
      const now = Date.now();
      if (now - lastBackPress < 2000) {
        BackHandler.exitApp();
        return true;
      }

      setLastBackPress(now);
      ToastAndroid.show(
        'बाहर निकलने के लिए दोबारा बैक दबाएं / Press back again to exit',
        ToastAndroid.SHORT
      );
      return true;
    };

    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [canGoBack, lastBackPress]);

  // High-frequency GPS Foreground Tracking (throttled: 6s or 15m)
  useEffect(() => {
    if (!enableBackgroundGps) return;

    let sub: Location.LocationSubscription | null = null;
    let isMounted = true;

    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') return;

        sub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High,
            timeInterval: 6000, // 6 seconds
            distanceInterval: 15, // 15 meters
          },
          (loc) => {
            if (!isMounted) return;
            const gpsPayload = {
              lat: loc.coords.latitude,
              lng: loc.coords.longitude,
              speed: loc.coords.speed ? Math.max(0, loc.coords.speed * 3.6) : 0, // km/h
              heading: loc.coords.heading || 0,
              accuracy: loc.coords.accuracy || 0,
              timestamp: loc.timestamp,
            };

            // Post GPS to WebView app context
            const code = `
              if (window.__ON_NATIVE_GPS_UPDATE) {
                window.__ON_NATIVE_GPS_UPDATE(${JSON.stringify(gpsPayload)});
              } else if (window.dispatchEvent) {
                window.dispatchEvent(new CustomEvent('native_gps_update', { detail: ${JSON.stringify(gpsPayload)} }));
              }
            `;
            webViewRef.current?.injectJavaScript(code);
          }
        );
      } catch (err) {
        console.warn('[RNCWebViewWrapper] GPS tracking subscription notice:', err);
      }
    })();

    return () => {
      isMounted = false;
      if (sub) sub.remove();
    };
  }, [enableBackgroundGps]);

  // Injected JavaScript before content loads: restores auth token & bridge APIs
  const injectedJsBeforeLoad = `
    (function() {
      // 1. Restore auth token to localStorage & memory
      try {
        const token = ${JSON.stringify(savedToken)};
        if (token && !localStorage.getItem('${authTokenKey}')) {
          localStorage.setItem('${authTokenKey}', token);
        }
      } catch(e) {}

      // 2. Install Native Bridge on window
      window.__IS_NATIVE_APP__ = true;
      window.__NATIVE_PLATFORM__ = 'android';
      window.__NATIVE_BRIDGE__ = {
        openDialer: function(phone) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'INTENT_CALL', phone: phone }));
        },
        openNavigation: function(lat, lng, label) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'INTENT_NAV', lat: lat, lng: lng, label: label }));
        },
        openUpi: function(upiUri) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'INTENT_UPI', uri: upiUri }));
        },
        saveAuthToken: function(tok) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'SET_AUTH_TOKEN', token: tok }));
        },
        setTripActive: function(active) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'SET_TRIP_ACTIVE', active: Boolean(active) }));
        },
        triggerSos: function(payload) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'SOS_TRIGGER', payload: payload }));
        }
      };
    })();
    true;
  `;

  // Intercept external native intents
  const handleShouldStartLoad = (request: { url: string }): boolean => {
    const { url } = request;

    // 1. Phone dialer
    if (url.startsWith('tel:')) {
      Linking.openURL(url).catch(() => {});
      return false;
    }

    // 2. WhatsApp links
    if (url.startsWith('whatsapp://') || url.startsWith('https://wa.me/')) {
      Linking.openURL(url).catch(() => {
        ToastAndroid.show('WhatsApp not installed', ToastAndroid.SHORT);
      });
      return false;
    }

    // 3. UPI payment intents (GPay, PhonePe, Paytm, BHIM)
    if (url.startsWith('upi://')) {
      Linking.openURL(url).catch(() => {
        ToastAndroid.show('No UPI App found for payment', ToastAndroid.SHORT);
      });
      return false;
    }

    // 4. Google Maps turn-by-turn navigation
    if (url.startsWith('google.navigation:') || url.includes('maps.google.com') || url.includes('google.com/maps')) {
      Linking.openURL(url).catch(() => {
        ToastAndroid.show('Google Maps not available', ToastAndroid.SHORT);
      });
      return false;
    }

    // 5. Android generic custom intents
    if (url.startsWith('intent://')) {
      try {
        const match = url.match(/scheme=([^;]+);/);
        if (match && match[1]) {
          const fallbackUrl = url.replace('intent://', match[1] + '://');
          Linking.openURL(fallbackUrl).catch(() => {});
        }
      } catch (e) {}
      return false;
    }

    return true;
  };

  // Handle messages posted from web application
  const handleMessage = async (event: any) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (!data || !data.type) return;

      switch (data.type) {
        case 'SET_AUTH_TOKEN':
          if (data.token) {
            await StorageService.setItem(authTokenKey, data.token);
            setSavedToken(data.token);
          }
          break;

        case 'INTENT_CALL':
          if (data.phone) {
            Linking.openURL(`tel:${data.phone}`).catch(() => {});
          }
          break;

        case 'INTENT_NAV':
          if (data.lat && data.lng) {
            const navUrl = `google.navigation:q=${data.lat},${data.lng}&mode=d`;
            Linking.openURL(navUrl).catch(() => {
              Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${data.lat},${data.lng}`).catch(() => {});
            });
          }
          break;

        case 'INTENT_UPI':
          if (data.uri) {
            Linking.openURL(data.uri).catch(() => {
              ToastAndroid.show('No UPI application found', ToastAndroid.SHORT);
            });
          }
          break;

        case 'SET_TRIP_ACTIVE':
          setIsTripActive(Boolean(data.active));
          break;

        default:
          if (onMessageReceived) {
            onMessageReceived(data.type, data.payload || data);
          }
      }
    } catch (e) {
      // Non-JSON message ignore
    }
  };

  // Bilingual Offline Error Screen
  const renderErrorScreen = useCallback(() => {
    return (
      <View style={styles.errorContainer}>
        <View style={styles.errorIconCircle}>
          <Text style={styles.errorIconText}>⚡</Text>
        </View>

        <Text style={styles.errorTitleHi}>इंटरनेट कनेक्शन नहीं है</Text>
        <Text style={styles.errorTitleEn}>No Internet Connection</Text>

        <Text style={styles.errorSubtitle}>
          कृपया अपना मोबाइल डेटा या वाई-फाई कनेक्शन जांचें।{'\n'}
          Please check your mobile data or Wi-Fi connection and tap below to retry.
        </Text>

        <TouchableOpacity
          style={styles.retryButton}
          onPress={() => {
            setHasError(false);
            setIsLoading(true);
            webViewRef.current?.reload();
          }}
          activeOpacity={0.85}
        >
          <Text style={styles.retryButtonText}>पुनः प्रयास करें / Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }, []);

  return (
    <View style={styles.container}>
      <StatusBar style="light" />

      {/* Persistently Mounted WebView */}
      <NativeWebView
        ref={webViewRef}
        source={{ uri: initialUrl }}
        style={styles.webView}
        cacheEnabled={true}
        domStorageEnabled={true}
        javaScriptEnabled={true}
        androidLayerType="hardware"
        cacheMode="LOAD_CACHE_ELSE_NETWORK"
        setSupportMultipleWindows={false}
        mixedContentMode="always"
        allowsInlineMediaPlayback={true}
        originWhitelist={['*']}
        injectedJavaScriptBeforeContentLoaded={injectedJsBeforeLoad}
        onShouldStartLoadWithRequest={handleShouldStartLoad}
        onNavigationStateChange={(navState: any) => {
          setCanGoBack(Boolean(navState?.canGoBack));
        }}
        onLoadStart={() => {
          setIsLoading(true);
          setHasError(false);
        }}
        onLoadEnd={() => {
          setIsLoading(false);
        }}
        onError={() => {
          setIsLoading(false);
          setHasError(true);
        }}
        onHttpError={(syntheticEvent: any) => {
          const { nativeEvent } = syntheticEvent || {};
          if (nativeEvent && nativeEvent.statusCode >= 500) {
            setHasError(true);
          }
        }}
        onMessage={handleMessage}
      />

      {/* Native Skeleton Loader (Visible only while initial HTML/Chromium is compiling) */}
      {isLoading && (
        <View style={styles.skeletonOverlay} pointerEvents="none">
          <View style={styles.skeletonHeader}>
            <Animated.View style={[styles.skeletonPill, { opacity: shimmerAnim }]} />
            <Animated.View style={[styles.skeletonCircle, { opacity: shimmerAnim }]} />
          </View>
          <Animated.View style={[styles.skeletonCard, { opacity: shimmerAnim }]} />
          <Animated.View style={[styles.skeletonCardLarge, { opacity: shimmerAnim }]} />
          <View style={styles.loaderFooter}>
            <ActivityIndicator size="small" color="#10B981" />
            <Text style={styles.loaderFooterText}>OneWayTaxiBihar • Fast Native Loading...</Text>
          </View>
        </View>
      )}

      {/* Bilingual Offline Overlay */}
      {hasError && renderErrorScreen()}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#070B13',
  },
  webView: {
    flex: 1,
    backgroundColor: '#070B13',
  },
  skeletonOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#070B13',
    padding: 16,
    zIndex: 99,
  },
  skeletonHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 24,
  },
  skeletonPill: {
    width: 140,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#1E293B',
  },
  skeletonCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#1E293B',
  },
  skeletonCard: {
    width: '100%',
    height: 80,
    borderRadius: 16,
    backgroundColor: '#1E293B',
    marginBottom: 16,
  },
  skeletonCardLarge: {
    width: '100%',
    height: 240,
    borderRadius: 20,
    backgroundColor: '#1E293B',
    marginBottom: 24,
  },
  loaderFooter: {
    position: 'absolute',
    bottom: 30,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  loaderFooterText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  errorContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#070B13',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    zIndex: 100,
  },
  errorIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderWidth: 2,
    borderColor: '#EF4444',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  errorIconText: {
    fontSize: 34,
    color: '#EF4444',
  },
  errorTitleHi: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 4,
  },
  errorTitleEn: {
    color: '#E2E8F0',
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 12,
  },
  errorSubtitle: {
    color: '#94A3B8',
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 28,
  },
  retryButton: {
    backgroundColor: '#10B981',
    paddingVertical: 14,
    paddingHorizontal: 32,
    borderRadius: 14,
    minHeight: 54,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
});
