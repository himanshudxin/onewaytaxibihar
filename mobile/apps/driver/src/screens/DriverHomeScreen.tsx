import { SafeAreaView } from 'react-native-safe-area-context';
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  Modal,
  Linking,
  Dimensions,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Location from 'expo-location';
import { useTheme } from '../../../../shared/theme/ThemeContext';
import { AppUpdaterModal } from '../../../../shared/components/AppUpdaterModal';
import { AppNotificationBanner } from '../../../../shared/components/AppNotificationBanner';
import { UberMapView } from '../../../../shared/components/UberMapView';
import { useDriver } from '../context/DriverContext';
import { MobileApiClient } from '../../../../shared/services/api';
import { FleetSyncService } from '../../../../shared/services/fleetSync';
import { ForegroundTrackingService } from '../services/ForegroundTrackingService';
import { NotificationService } from '../../../../shared/services/notifications';
import { formatCurrency } from '../../../../shared/utils/formatters';
import {
  Power,
  Navigation,
  MapPin,
  Clock,
  ChevronRight,
  ShieldAlert,
  Zap,
  BatteryCharging,
  Calendar,
  Menu,
  Wallet,
  Sun,
  Moon,
  Smartphone,
  PhoneCall,
  X,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react-native';
import { useDispatchOffers } from '../hooks/useDispatchOffers';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

export const DriverHomeScreen = ({ navigation }: any) => {
  const {
    driver,
    isDutyOnline,
    toggleDuty,
    activeOffer,
    setActiveOffer,
    activeTrip,
    earnings,
  } = useDriver();
  const { colors, isDark, themeMode, setThemeMode } = useTheme();

  const [showBatteryModal, setShowBatteryModal] = useState(false);
  const [showMenuModal, setShowMenuModal] = useState(false);
  const [driverCoords, setDriverCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [bannerState, setBannerState] = useState<{
    visible: boolean;
    variant: 'dispatch' | 'success' | 'warning' | 'danger' | 'info';
    title: string;
    message: string;
  }>({ visible: false, variant: 'info', title: '', message: '' });

  // Live Location Watcher & Telemetry Pipeline
  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    let isMounted = true;

    if (isDutyOnline) {
      (async () => {
        try {
          const { status } = await Location.requestForegroundPermissionsAsync();
          if (status !== 'granted') return;

          const initial = await Location.getLastKnownPositionAsync().catch(() => null);
          if (initial && isMounted) {
            const { latitude, longitude, heading, speed } = initial.coords;
            setDriverCoords({ lat: latitude, lng: longitude });
            ForegroundTrackingService.broadcastCoordinates(latitude, longitude, heading || 0, speed || 0);
          }

          sub = await Location.watchPositionAsync(
            {
              accuracy: Location.Accuracy.High,
              timeInterval: 3000,
              distanceInterval: 8,
            },
            (loc) => {
              if (!isMounted) return;
              const { latitude, longitude, heading, speed } = loc.coords;
              setDriverCoords({ lat: latitude, lng: longitude });
              ForegroundTrackingService.broadcastCoordinates(latitude, longitude, heading || 0, speed || 0);
            }
          );
        } catch (err) {
          console.warn('[DriverHomeScreen] Location watch notice:', err);
        }
      })();
    }

    return () => {
      isMounted = false;
      if (sub) {
        (sub as any).remove();
      }
    };
  }, [isDutyOnline]);

  // Broadcast offers polling
  const { offers: broadcastOffers, claimOffer, rejectOffer } = useDispatchOffers(isDutyOnline);

  // Sleek in-app notification banner when a fresh offer arrives
  useEffect(() => {
    if (broadcastOffers.length > 0 && isDutyOnline) {
      const top = broadcastOffers[0];
      setBannerState({
        visible: true,
        variant: 'dispatch',
        title: `${top.originCity} -> ${top.destCity}`,
        message: `New ride request • Net ₹${top.driverNetEarnings} • Tap Accept below`,
      });
    }
  }, [broadcastOffers.length, isDutyOnline]);

  const showNotice = (
    variant: 'dispatch' | 'success' | 'warning' | 'danger' | 'info',
    title: string,
    message: string
  ) => {
    setBannerState({ visible: true, variant, title, message });
    setTimeout(() => {
      setBannerState((prev) => ({ ...prev, visible: false }));
    }, 4500);
  };

  const handleToggleDuty = async (nextVal: boolean) => {
    await toggleDuty(nextVal);
    if (nextVal) {
      showNotice(
        'success',
        lang === 'hi' ? 'आप अब ऑन ड्यूटी हैं' : 'You are now Online',
        lang === 'hi' ? 'आसपास की बुकिंग तुरंत स्क्रीन पर दिखेंगी।' : 'Ready for nearby outstation & local dispatch offers.'
      );
      const reviewed = await ForegroundTrackingService.hasReviewedBatteryGuide();
      if (!reviewed) {
        setShowBatteryModal(true);
      }
    } else {
      showNotice(
        'info',
        lang === 'hi' ? 'आप ऑफ ड्यूटी हैं' : 'You are now Offline',
        lang === 'hi' ? 'नई राइड अलर्ट अस्थायी रूप से बंद हैं।' : 'Duty paused. Go online anytime to resume receiving trips.'
      );
    }
  };

  const handleDismissBatteryModal = async () => {
    await ForegroundTrackingService.setBatteryGuideDismissed();
    setShowBatteryModal(false);
  };

  const handleEmergencySos = async () => {
    try {
      await MobileApiClient.sendDriverSos({
        bookingId: activeTrip?.referenceNumber || activeTrip?.id,
        lat: driverCoords?.lat,
        lng: driverCoords?.lng,
        reason: 'Driver triggered SOS from Home Console',
      });
    } catch (e) { }
    Alert.alert(
      lang === 'hi' ? 'इमरजेंसी SOS भेजा गया' : 'Emergency SOS Dispatched',
      lang === 'hi'
        ? 'कंट्रोल रूम को आपकी लाइव GPS लोकेशन भेज दी गई है। क्या आप 112 हेल्पलाइन पर कॉल करना चाहते हैं?'
        : 'Central Dispatch received your live GPS coordinates. Call Police Emergency (112) right now?',
      [
        { text: lang === 'hi' ? 'रद्द करें' : 'Cancel', style: 'cancel' },
        { text: 'Call 112 SOS', style: 'destructive', onPress: () => Linking.openURL('tel:112') },
      ]
    );
  };

  const monthlyUsed = Number(driver?.postAcceptCancelCount) || 0;
  const freeCancelsLeft =
    driver?.freeCancelsRemaining !== undefined
      ? Number(driver.freeCancelsRemaining)
      : Math.max(0, 5 - monthlyUsed);
  const walletBal = Number(driver?.walletBalance) || 0;
  const mapHeight = Math.round(SCREEN_HEIGHT * 0.48);

  const primaryOffer = broadcastOffers[0] || null;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      {/* Top Half: Full-Bleed Map Canvas (Google/inDrive Style) */}
      <View style={[styles.mapWrap, { height: mapHeight }]}>
        <UberMapView
          mapRole="driver"
          originCity={activeTrip ? activeTrip.pickupCity : driver?.currentCity || 'Patna'}
          destinationCity={activeTrip ? activeTrip.dropCity : ''}
          liveUserLocation={driverCoords ? { lat: driverCoords.lat, lng: driverCoords.lng } : undefined}
          pickupLabel={isDutyOnline ? (lang === 'hi' ? 'ऑन ड्यूटी GPS' : 'Live Driver GPS') : 'Standby GPS'}
          height={mapHeight}
          interactive={true}
          showNearbyCabs={true}
        />

        {/* Floating Map Header Overlay */}
        <SafeAreaView edges={['top']} pointerEvents="box-none" style={styles.floatingTopBar}>
          <View style={styles.topRow}>
            {/* Menu Button */}
            <TouchableOpacity
              style={[
                styles.circleBtn,
                {
                  backgroundColor: isDark ? 'rgba(20, 25, 35, 0.94)' : 'rgba(255, 255, 255, 0.96)',
                  borderColor: colors.border,
                },
              ]}
              onPress={() => setShowMenuModal(true)}
              activeOpacity={0.8}
            >
              <Menu size={20} color={colors.text} />
              {monthlyUsed >= 4 && <View style={styles.menuAlertDot} />}
            </TouchableOpacity>

            {/* Center Earnings & Free Cancels Capsule */}
            <TouchableOpacity
              style={[
                styles.centerEarningsPill,
                {
                  backgroundColor: isDark ? 'rgba(20, 25, 35, 0.94)' : 'rgba(255, 255, 255, 0.96)',
                  borderColor: colors.border,
                },
              ]}
              onPress={() => navigation.navigate('Earnings')}
              activeOpacity={0.85}
            >
              <Text style={[styles.centerPillValue, { color: colors.brandGreen || '#10B981' }]}>
                {formatCurrency(earnings?.todayEarnings || 0)}
              </Text>
              <View style={[styles.pillDot, { backgroundColor: colors.border }]} />
              <Text style={[styles.centerPillSub, { color: freeCancelsLeft <= 1 ? '#F59E0B' : colors.textSecondary }]}>
                {freeCancelsLeft}/5 {lang === 'hi' ? 'फ्री रद्द' : 'Free Cancels'}
              </Text>
            </TouchableOpacity>

            {/* SOS Quick Button */}
            <TouchableOpacity
              style={[styles.sosCircleBtn, { backgroundColor: '#DC2626' }]}
              onPress={handleEmergencySos}
              activeOpacity={0.85}
            >
              <ShieldAlert size={16} color="#FFFFFF" />
              <Text style={styles.sosBtnText}>SOS</Text>
            </TouchableOpacity>
          </View>

          {/* Professional In-App Toast Banner */}
          <View style={{ marginTop: 10 }}>
            <AppNotificationBanner
              visible={bannerState.visible}
              variant={bannerState.variant}
              title={bannerState.title}
              message={bannerState.message}
              onDismiss={() => setBannerState((p) => ({ ...p, visible: false }))}
            />
          </View>
        </SafeAreaView>
      </View>

      {/* Bottom Ergonomic Thumb-Zone Sheet */}
      <View
        style={[
          styles.bottomSheet,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
          },
        ]}
      >
        <View style={styles.handleBarWrap}>
          <View style={[styles.handleBar, { backgroundColor: isDark ? '#334155' : '#CBD5E1' }]} />
        </View>

        <ScrollView contentContainerStyle={styles.sheetScroll} showsVerticalScrollIndicator={false}>
          {/* 1. Large One-Tap Duty Toggle Button (54px+ Thumb Target) */}
          <TouchableOpacity
            onPress={() => handleToggleDuty(!isDutyOnline)}
            activeOpacity={0.88}
            style={[
              styles.dutyMasterBtn,
              {
                backgroundColor: isDutyOnline
                  ? isDark
                    ? 'rgba(16, 185, 129, 0.14)'
                    : '#ECFDF5'
                  : '#059669',
                borderColor: '#059669',
                borderWidth: isDutyOnline ? 1.5 : 0,
              },
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View
                style={[
                  styles.dutyIndicatorDot,
                  { backgroundColor: isDutyOnline ? '#10B981' : '#FFFFFF' },
                ]}
              />
              <Text
                style={[
                  styles.dutyMasterText,
                  { color: isDutyOnline ? '#10B981' : '#FFFFFF' },
                ]}
              >
                {isDutyOnline
                  ? lang === 'hi'
                    ? 'ऑन ड्यूटी • राइड खोज रहे हैं'
                    : 'ON DUTY • RECEIVING RIDES'
                  : lang === 'hi'
                    ? 'ऑन ड्यूटी शुरू करें (GO ONLINE)'
                    : 'GO ONLINE • START RIDES'}
              </Text>
            </View>
            <Power size={18} color={isDutyOnline ? '#10B981' : '#FFFFFF'} />
          </TouchableOpacity>

          {/* 2. Monthly 5-Free Cancellation Warning / Red Alert Strip (Compact & Professional) */}
          {(driver?.alertStatus === 'RED_ALERT' || monthlyUsed >= 4) && (
            <View
              style={[
                styles.policyBanner,
                {
                  backgroundColor:
                    monthlyUsed > 5 || driver?.alertStatus === 'RED_ALERT'
                      ? 'rgba(220, 38, 38, 0.12)'
                      : 'rgba(217, 119, 6, 0.12)',
                  borderColor:
                    monthlyUsed > 5 || driver?.alertStatus === 'RED_ALERT' ? '#DC2626' : '#D97706',
                },
              ]}
            >
              <AlertTriangle
                size={18}
                color={monthlyUsed > 5 || driver?.alertStatus === 'RED_ALERT' ? '#EF4444' : '#F59E0B'}
              />
              <Text style={[styles.policyBannerText, { color: colors.text }]}>
                {monthlyUsed > 5 || driver?.alertStatus === 'RED_ALERT'
                  ? lang === 'hi'
                    ? 'महीने के 5 फ्री कैंसिलेशन पूरे हो चुके हैं — अब प्रत्येक कैंसिलेशन पर ₹100 शुल्क लगेगा।'
                    : '5 free monthly cancellations used. ₹100 fee applies per extra cancellation & payouts locked.'
                  : freeCancelsLeft === 0
                    ? '0 free cancellations left this month. Next post-accept cancel will be charged ₹100.'
                    : `${freeCancelsLeft} free cancellation left this month (4/5 used).`}
              </Text>
            </View>
          )}

          {/* 3. Compact 3-Column Metrics Strip */}
          <View style={[styles.statsStrip, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}>
            <View style={styles.statCell}>
              <Text style={[styles.statLabel, { color: colors.textMuted }]}>
                {lang === 'hi' ? 'आज की कमाई' : 'TODAY NET'}
              </Text>
              <Text style={[styles.statVal, { color: colors.brandGreen || '#10B981' }]}>
                {formatCurrency(earnings?.todayEarnings || 0)}
              </Text>
            </View>

            <View style={[styles.statDivider, { backgroundColor: colors.border }]} />

            <View style={styles.statCell}>
              <Text style={[styles.statLabel, { color: colors.textMuted }]}>
                {lang === 'hi' ? 'वॉलेट' : 'WALLET'}
              </Text>
              <Text style={[styles.statVal, { color: walletBal < 0 ? '#EF4444' : colors.text }]}>
                {walletBal < 0 ? `-${formatCurrency(Math.abs(walletBal))}` : formatCurrency(walletBal)}
              </Text>
            </View>

            <View style={[styles.statDivider, { backgroundColor: colors.border }]} />

            <View style={styles.statCell}>
              <Text style={[styles.statLabel, { color: colors.textMuted }]}>
                {lang === 'hi' ? 'फ्री कैंसिल' : 'FREE CANCELS'}
              </Text>
              <Text style={[styles.statVal, { color: freeCancelsLeft === 0 ? '#EF4444' : '#F59E0B' }]}>
                {freeCancelsLeft} / 5
              </Text>
            </View>
          </View>

          {/* 4. Primary Action Zone: Active Trip -> Single Incoming Offer -> Standby */}
          {activeTrip ? (
            <TouchableOpacity
              style={[styles.activeTripCard, { backgroundColor: colors.surfaceElevated, borderColor: '#10B981' }]}
              onPress={() => navigation.navigate('TripExecution')}
              activeOpacity={0.85}
            >
              <View style={styles.offerTopRow}>
                <View style={styles.liveTag}>
                  <Text style={styles.liveTagText}>ACTIVE TRIP</Text>
                </View>
                <Text style={[styles.refCode, { color: colors.textMuted }]}>{activeTrip.referenceNumber}</Text>
              </View>
              <Text style={[styles.routeBig, { color: colors.text }]}>
                {activeTrip.pickupCity} → {activeTrip.dropCity}
              </Text>
              <Text style={[styles.addrSub, { color: colors.textSecondary }]} numberOfLines={1}>
                Pickup: {activeTrip.pickupAddress}
              </Text>
              <View style={styles.continueRow}>
                <Text style={styles.continueText}>
                  {lang === 'hi' ? 'नेविगेशन और ट्रिप खोलें' : 'Open Navigation & Trip Console'}
                </Text>
                <ChevronRight size={18} color="#10B981" />
              </View>
            </TouchableOpacity>
          ) : primaryOffer ? (
            <View
              style={[
                styles.offerCardClean,
                {
                  backgroundColor: colors.surfaceElevated,
                  borderColor: '#10B981',
                },
              ]}
            >
              <View style={styles.offerTopRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={styles.liveTag}>
                    <Text style={styles.liveTagText}>NEW DISPATCH</Text>
                  </View>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textSecondary }}>
                    {String(primaryOffer.cabTier).toUpperCase()}
                  </Text>
                </View>
                {broadcastOffers.length > 1 && (
                  <TouchableOpacity onPress={() => navigation.navigate('TripOfferModal')}>
                    <Text style={{ color: '#F59E0B', fontSize: 11.5, fontWeight: '800' }}>
                      +{broadcastOffers.length - 1} more ›
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

              <Text style={[styles.routeBig, { color: colors.text }]}>
                {primaryOffer.originCity} → {primaryOffer.destCity}
              </Text>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
                <Calendar size={13} color="#F59E0B" />
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.textSecondary }}>
                  {primaryOffer.pickupDateTimeFormatted}
                </Text>
              </View>

              <View style={styles.payoutSplitRow}>
                <View>
                  <Text style={[styles.statLabel, { color: colors.textMuted }]}>YOUR NET PAYOUT</Text>
                  <Text style={{ fontSize: 22, fontWeight: '900', color: '#10B981' }}>
                    ₹{primaryOffer.driverNetEarnings}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[styles.statLabel, { color: colors.textMuted }]}>TOTAL FARE</Text>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>
                    ₹{primaryOffer.totalFare}
                  </Text>
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                <TouchableOpacity
                  onPress={() => {
                    NotificationService.stopUrgentDispatchAlert();
                    MobileApiClient.declineTripOffer(primaryOffer.bookingId).catch(() => { });
                    rejectOffer(primaryOffer.bookingId);
                    showNotice('info', 'Offer Declined', 'Declining before acceptance carries zero penalty.');
                  }}
                  style={[styles.btnDecline, { borderColor: colors.border, backgroundColor: colors.surface }]}
                  activeOpacity={0.8}
                >
                  <Text style={{ color: colors.textSecondary, fontSize: 14, fontWeight: '800' }}>
                    {lang === 'hi' ? 'छोड़ें' : 'Decline'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={async () => {
                    NotificationService.stopUrgentDispatchAlert();
                    const res = await claimOffer(primaryOffer.bookingId);
                    if (res.alreadyClaimed) {
                      showNotice('warning', 'Trip Already Assigned', 'Another partner accepted this request first.');
                    } else if (res.success) {
                      showNotice('success', 'Trip Accepted!', `${primaryOffer.originCity} -> ${primaryOffer.destCity} added to Active Trip.`);
                      FleetSyncService.init().catch(() => { });
                    } else {
                      showNotice('danger', 'Unable to Accept', res.message || 'Please try again.');
                    }
                  }}
                  style={styles.btnAccept}
                  activeOpacity={0.85}
                >
                  <Zap size={16} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: 14.5, fontWeight: '900' }}>
                    {lang === 'hi' ? 'राइड स्वीकार करें' : 'ACCEPT TRIP'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : activeOffer ? (
            <TouchableOpacity
              style={[styles.offerCardClean, { backgroundColor: colors.surfaceElevated, borderColor: '#F59E0B' }]}
              onPress={() => navigation.navigate('TripOfferModal')}
              activeOpacity={0.85}
            >
              <Text style={{ color: '#F59E0B', fontSize: 11, fontWeight: '900' }}>INCOMING RIDE OFFER</Text>
              <Text style={[styles.routeBig, { color: colors.text }]}>
                {activeOffer.pickupCity} → {activeOffer.dropCity}
              </Text>
              <Text style={{ color: '#10B981', fontSize: 16, fontWeight: '900', marginTop: 4 }}>
                Net {formatCurrency(activeOffer.estimatedEarnings)} • Tap to Review →
              </Text>
            </TouchableOpacity>
          ) : (
            <View style={[styles.standbyCard, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}>
              <Clock size={24} color={isDutyOnline ? '#10B981' : colors.textMuted} />
              <Text style={[styles.standbyTitle, { color: colors.text }]}>
                {isDutyOnline
                  ? lang === 'hi'
                    ? 'नई बुकिंग की प्रतीक्षा में'
                    : 'Waiting for Nearby Bookings'
                  : lang === 'hi'
                    ? 'आप अभी ऑफ ड्यूटी हैं'
                    : 'You are Offline'}
              </Text>
              <Text style={[styles.standbySub, { color: colors.textSecondary }]}>
                {isDutyOnline
                  ? lang === 'hi'
                    ? 'यात्री के बुक करते ही आपको 25 सेकंड का अलर्ट सुनाई देगा।'
                    : 'Keep GPS active. Incoming rides chime automatically with 25s accept window.'
                  : lang === 'hi'
                    ? 'राइड प्राप्त करने के लिए ऊपर हरा बटन दबाकर ऑन ड्यूटी हों।'
                    : 'Tap GO ONLINE above to start receiving outstation & airport bookings.'}
              </Text>
            </View>
          )}
        </ScrollView>
      </View>

      {/* Quick Driver Preferences Drawer (Language, Phone Auto Theme, Helpline) */}
      <Modal visible={showMenuModal} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={[styles.menuCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.menuHeader}>
              <View>
                <Text style={[styles.menuTitle, { color: colors.text }]}>{driver?.fullName || 'Driver Partner'}</Text>
                <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                  {driver?.documents?.vehiclePlateNumber || 'Verified Fleet Partner'} • {(driver?.rating || 5.0).toFixed(1)} ★
                </Text>
              </View>
              <TouchableOpacity onPress={() => setShowMenuModal(false)} style={{ padding: 6 }}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            {/* Language Switch */}
            <Text style={[styles.menuSectionLabel, { color: colors.textMuted }]}>LANGUAGE / भाषा</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
              <TouchableOpacity
                onPress={() => setLang('en')}
                style={[styles.choiceChip, { borderColor: lang === 'en' ? '#059669' : colors.border, backgroundColor: lang === 'en' ? 'rgba(5,150,105,0.14)' : colors.surfaceElevated }]}
              >
                <Text style={{ color: lang === 'en' ? '#10B981' : colors.text, fontWeight: '800' }}>English</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setLang('hi')}
                style={[styles.choiceChip, { borderColor: lang === 'hi' ? '#059669' : colors.border, backgroundColor: lang === 'hi' ? 'rgba(5,150,105,0.14)' : colors.surfaceElevated }]}
              >
                <Text style={{ color: lang === 'hi' ? '#10B981' : colors.text, fontWeight: '800' }}>हिंदी (Hindi)</Text>
              </TouchableOpacity>
            </View>

            {/* Theme Mode (Phone Default Auto / Light / Dark) */}
            <Text style={[styles.menuSectionLabel, { color: colors.textMuted }]}>DISPLAY THEME</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 16 }}>
              {(['system', 'light', 'dark'] as const).map((m) => (
                <TouchableOpacity
                  key={m}
                  onPress={() => setThemeMode(m)}
                  style={[
                    styles.choiceChip,
                    {
                      borderColor: themeMode === m ? '#059669' : colors.border,
                      backgroundColor: themeMode === m ? 'rgba(5,150,105,0.14)' : colors.surfaceElevated,
                      flexDirection: 'row',
                      gap: 5,
                    },
                  ]}
                >
                  {m === 'system' ? (
                    <Smartphone size={14} color={themeMode === m ? '#10B981' : colors.textMuted} />
                  ) : m === 'light' ? (
                    <Sun size={14} color={themeMode === m ? '#10B981' : colors.textMuted} />
                  ) : (
                    <Moon size={14} color={themeMode === m ? '#10B981' : colors.textMuted} />
                  )}
                  <Text style={{ color: themeMode === m ? '#10B981' : colors.text, fontWeight: '800', fontSize: 12 }}>
                    {m === 'system' ? 'Phone Auto' : m === 'light' ? 'Light' : 'Dark'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity
              onPress={() => {
                setShowMenuModal(false);
                Linking.openURL('tel:6206494214');
              }}
              style={[styles.menuActionBtn, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}
            >
              <PhoneCall size={16} color="#10B981" />
              <Text style={{ color: colors.text, fontWeight: '700', flex: 1 }}>Call Fleet Support (+91 6206494214)</Text>
              <ChevronRight size={16} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Commercial Android Battery Optimization Modal */}
      <Modal visible={showBatteryModal} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={[styles.batteryCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(217, 119, 6, 0.15)', justifyContent: 'center', alignItems: 'center', marginBottom: 12 }}>
              <BatteryCharging size={26} color="#D97706" />
            </View>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, textAlign: 'center', marginBottom: 8 }}>
              Keep Rides Ringing in Background
            </Text>
            <Text style={{ fontSize: 13, color: colors.textSecondary, textAlign: 'center', lineHeight: 18, marginBottom: 16 }}>
              Set Battery Saver to "No Restrictions" in Android Settings so incoming rides ring even when your phone screen is locked.
            </Text>
            <TouchableOpacity
              style={{ width: '100%', minHeight: 50, backgroundColor: '#059669', borderRadius: 12, justifyContent: 'center', alignItems: 'center' }}
              onPress={handleDismissBatteryModal}
              activeOpacity={0.85}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '800' }}>Understood & Enabled</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <AppUpdaterModal app="driver" currentVersion="1.2.0" />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  mapWrap: { width: '100%', position: 'relative' },
  floatingTopBar: {
    position: 'absolute',
    top: 8,
    left: 14,
    right: 14,
    zIndex: 20,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  circleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 6,
    position: 'relative',
  },
  menuAlertDot: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: '#EF4444',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  centerEarningsPill: {
    flex: 1,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    gap: 8,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 6,
  },
  centerPillValue: { fontSize: 14, fontWeight: '900' },
  pillDot: { width: 4, height: 4, borderRadius: 2 },
  centerPillSub: { fontSize: 12, fontWeight: '700' },
  sosCircleBtn: {
    height: 42,
    paddingHorizontal: 12,
    borderRadius: 21,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    elevation: 6,
  },
  sosBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },

  bottomSheet: {
    flex: 1,
    marginTop: -22,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 8,
    elevation: 16,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
  },
  handleBarWrap: { alignItems: 'center', marginBottom: 10 },
  handleBar: { width: 40, height: 4, borderRadius: 2 },
  sheetScroll: { paddingBottom: 24, gap: 12 },

  dutyMasterBtn: {
    minHeight: 54,
    borderRadius: 16,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dutyIndicatorDot: { width: 10, height: 10, borderRadius: 5 },
  dutyMasterText: { fontSize: 14, fontWeight: '900', letterSpacing: 0.4 },

  policyBanner: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  policyBannerText: { flex: 1, fontSize: 11.5, fontWeight: '700', lineHeight: 16 },

  statsStrip: {
    flexDirection: 'row',
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  statCell: { flex: 1, alignItems: 'center' },
  statDivider: { width: 1, marginVertical: 2 },
  statLabel: { fontSize: 9.5, fontWeight: '800', letterSpacing: 0.4 },
  statVal: { fontSize: 15.5, fontWeight: '900', marginTop: 2 },

  activeTripCard: {
    borderRadius: 16,
    borderWidth: 2,
    padding: 14,
    gap: 4,
  },
  offerCardClean: {
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 14,
  },
  offerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  liveTag: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  liveTagText: { color: '#10B981', fontSize: 10, fontWeight: '900' },
  refCode: { fontSize: 11, fontWeight: '700' },
  routeBig: { fontSize: 18, fontWeight: '900' },
  addrSub: { fontSize: 12, marginTop: 2 },
  continueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(148,163,184,0.18)',
  },
  continueText: { color: '#10B981', fontSize: 13.5, fontWeight: '800' },

  payoutSplitRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(148,163,184,0.18)',
  },
  btnDecline: {
    flex: 1,
    minHeight: 54,
    borderRadius: 14,
    borderWidth: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnAccept: {
    flex: 2,
    minHeight: 54,
    borderRadius: 14,
    backgroundColor: '#059669',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
  },

  standbyCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
    alignItems: 'center',
    gap: 6,
  },
  standbyTitle: { fontSize: 15, fontWeight: '800', marginTop: 4 },
  standbySub: { fontSize: 12, textAlign: 'center', lineHeight: 17 },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  menuCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
  },
  menuHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  menuTitle: { fontSize: 17, fontWeight: '900' },
  menuSectionLabel: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.6, marginBottom: 8 },
  choiceChip: {
    flex: 1,
    minHeight: 42,
    borderRadius: 10,
    borderWidth: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
  },
  menuActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  batteryCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 18,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
  },
});
